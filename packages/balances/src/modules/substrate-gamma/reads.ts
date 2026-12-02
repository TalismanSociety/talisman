import { subGammaTokenId } from "@talismn/chaindata-provider"
import { isAddressEqual } from "@talismn/crypto"
import { groupBy } from "lodash-es"

import type { IBalance } from "../../types"
import type { FetchBalanceErrors, FetchBalanceResults } from "../../types/IBalanceModule"
import type { BalanceDef } from "../shared/types"
import type { GammaDeposit } from "./chain"
import { MODULE_TYPE } from "./config"
import { toGammaBalance } from "./deposits"
import { toGammaToken } from "./fetchTokens"
import { type GammaPair, type GammaStorage, gammaSlotId } from "./storage"

/** A runtime answer, or the reason there is none, with the storage it was read for. */
export type GammaRead<T> = { seen: string; value: T | Error }

/** The last read of each account's funded deposits and of each pair's borrowed deposit */
export type GammaReads = {
  /** by account */
  funded: ReadonlyMap<string, GammaRead<GammaDeposit[]>>
  /** by `gammaSlotId` */
  borrowed: ReadonlyMap<string, GammaRead<GammaDeposit | null>>
}

export const NO_GAMMA_READS: GammaReads = { funded: new Map(), borrowed: new Map() }

export type GammaPlan = {
  /** Reads storage settles alone: an account that funds nothing, a slot nobody lends on */
  settled: GammaReads
  /** Accounts to run `get_gamma_deposits_for_coldkey` for */
  funded: { account: string; seen: string }[]
  /** Pairs to run `get_gamma_deposit` for */
  borrowed: (GammaPair & { seen: string })[]
}

const isDue = <T>(
  read: GammaRead<T> | undefined,
  seen: string,
  refresh: boolean,
  drifts: (value: T) => boolean
) => !read || read.seen !== seen || (refresh && (read.value instanceof Error || drifts(read.value)))

/** A cap above zero refills the spendable amount with time. A cap of zero keeps it at zero. */
const refills = ({ dailySpendCap }: GammaDeposit) => !!dailySpendCap

/**
 * The reads that `storage` shows are out of date. `refresh` also plans the reads that go out of
 * date while storage stays the same: a failed read, and a capped deposit, whose allowance refills
 * with time. Without the funder index every account's funded read is one of those.
 */
export const planGammaReads = (
  pairs: GammaPair[],
  storage: GammaStorage,
  reads: GammaReads,
  refresh: boolean
): GammaPlan => {
  const { fundedKeys } = storage
  const settledFunded = new Map<string, GammaRead<GammaDeposit[]>>()
  const settledBorrowed = new Map<string, GammaRead<GammaDeposit | null>>()
  const funded: GammaPlan["funded"] = []
  const borrowed: GammaPlan["borrowed"] = []

  for (const [account, accountPairs] of Object.entries(groupBy(pairs, "account"))) {
    const slots =
      fundedKeys &&
      accountPairs.flatMap(({ netuid }) =>
        (fundedKeys.get(gammaSlotId(netuid, account)) ?? []).map((key) => gammaSlotId(netuid, key))
      )
    const seen = JSON.stringify(
      slots?.map((slot) => [slot, storage.deposits.get(slot)?.raw ?? null]) ?? null
    )
    const due = isDue(
      reads.funded.get(account),
      seen,
      refresh,
      (deposits) => !slots || deposits.some(refills)
    )
    if (!due) continue
    if (!slots || slots.length) funded.push({ account, seen })
    else settledFunded.set(account, { seen, value: [] })
  }

  for (const { netuid, account } of pairs) {
    const slot = gammaSlotId(netuid, account)
    const deposit = storage.deposits.get(slot)
    const seen = deposit?.raw ?? ""
    const due = isDue(reads.borrowed.get(slot), seen, refresh, (held) => !!held && refills(held))
    if (!due) continue
    if (deposit && deposit.balance > 0n && !isAddressEqual(deposit.coldkey, account))
      borrowed.push({ netuid, account, seen })
    else settledBorrowed.set(slot, { seen, value: null })
  }

  return { settled: { funded: settledFunded, borrowed: settledBorrowed }, funded, borrowed }
}

export const mergeGammaReads = (reads: GammaReads, newer: GammaReads): GammaReads => ({
  funded: new Map([...reads.funded, ...newer.funded]),
  borrowed: new Map([...reads.borrowed, ...newer.borrowed]),
})

/** Every planned call as failed, so that a refresh plans it again. */
export const failGammaPlan = ({ funded, borrowed }: GammaPlan, error: Error): GammaReads => ({
  funded: new Map(funded.map(({ account, seen }) => [account, { seen, value: error }])),
  borrowed: new Map(
    borrowed.map(({ netuid, account, seen }) => [
      gammaSlotId(netuid, account),
      { seen, value: error },
    ])
  ),
})

/** The linked owners of these deposits' keys, or `null` unless every key's owner was read. */
const ownersOf = (owners: GammaStorage["owners"], deposits: GammaDeposit[]) => {
  if (!owners || !deposits.every(({ hotkey }) => owners.has(hotkey))) return null
  return new Map(
    deposits.flatMap(({ hotkey }) => {
      const owner = owners.get(hotkey)
      return owner ? [[hotkey, owner] as const] : []
    })
  )
}

export const toGammaResults = (
  networkId: string,
  balanceDefs: BalanceDef<typeof MODULE_TYPE>[],
  reads: GammaReads,
  owners: GammaStorage["owners"]
): FetchBalanceResults => {
  const success: IBalance[] = []
  const errors: FetchBalanceErrors = []
  for (const { token, address } of balanceDefs) {
    const fail = (error: Error) => errors.push({ tokenId: token.id, address, error })

    const funded =
      reads.funded.get(address)?.value ?? new Error(`${MODULE_TYPE} of ${address} is not read`)
    if (funded instanceof Error) {
      fail(funded)
      continue
    }
    const deposits = funded.filter(({ netuid, balance }) => netuid === token.netuid && balance > 0n)
    const borrowed = reads.borrowed.get(gammaSlotId(token.netuid, address))?.value ?? null
    const balance = toGammaBalance(
      address,
      token.id,
      deposits,
      ownersOf(owners, deposits),
      borrowed instanceof Error ? null : borrowed
    )
    if (balance) success.push(balance)
    // An error keeps a stored borrowed-only balance as stale; no result would delete it.
    else if (borrowed instanceof Error)
      fail(new Error(`Failed to read borrowed ${MODULE_TYPE} on ${networkId}`))
  }

  const requestedTokenIds = new Set(balanceDefs.map(({ token }) => token.id))
  const unknownNetuids = new Set(
    [...reads.funded.values()]
      .flatMap(({ value }) => (value instanceof Error ? [] : value))
      .filter(
        ({ netuid, balance }) =>
          balance > 0n && !requestedTokenIds.has(subGammaTokenId(networkId, netuid))
      )
      .map(({ netuid }) => netuid)
  )

  return {
    success,
    errors,
    dynamicTokens: [...unknownNetuids].map((netuid) => toGammaToken(networkId, { netuid })),
  }
}
