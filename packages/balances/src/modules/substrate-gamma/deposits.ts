import { parseSubGammaTokenId } from "@talismn/chaindata-provider"
import { isAddressEqual } from "@talismn/crypto"

import type { AmountWithLabel, IBalance } from "../../types"
import type { GammaDeposit } from "./chain"
import { MODULE_TYPE } from "./config"

const DEPOSIT_LABEL_PREFIX = "gamma-deposit:"
const BORROWED_LABEL_PREFIX = "gamma-borrowed:"

type GammaDepositMeta = {
  type: "gamma-deposit"
  hotkey: string
  ownership: GammaDepositOwnership
  spendable: string
  dailySpendCap: string | null
}

type GammaBorrowedMeta = {
  type: "gamma-borrowed"
  lender: string
  spendable: string
  dailySpendCap: string | null
}

export type GammaDepositStatus = "open" | "capped" | "paused"

export type GammaDepositOwnership = "own" | "lent" | "unknown"

export type GammaDepositView = {
  hotkey: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
  status: GammaDepositStatus
  ownership: GammaDepositOwnership
}

/** Gamma another coldkey funded on a deposit whose key is the account. Never in a total. */
export type GammaBorrowedView = {
  lender: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
  status: GammaDepositStatus
}

type GammaAmounts = Pick<GammaDepositView, "balance" | "spendable" | "dailySpendCap">

const getStatus = ({ balance, spendable, dailySpendCap }: GammaAmounts) => {
  if (dailySpendCap === 0n) return "paused"
  if (spendable < balance) return "capped"
  return "open"
}

/** `owners` null: the owner read did not happen; a key missing from it is linked to no coldkey */
const getOwnership = (
  account: string,
  hotkey: string,
  owners: ReadonlyMap<string, string | null> | null
): GammaDepositOwnership => {
  if (isAddressEqual(hotkey, account)) return "own"
  if (!owners) return "unknown"
  const owner = owners.get(hotkey)
  return owner && isAddressEqual(owner, account) ? "own" : "lent"
}

const toAmountMeta = ({ spendable, dailySpendCap }: GammaDeposit) => ({
  spendable: spendable.toString(),
  dailySpendCap: dailySpendCap?.toString() ?? null,
})

export const toGammaBalance = ({
  address,
  tokenId,
  funded,
  owners,
  borrowed,
  held = 0n,
}: {
  address: string
  tokenId: string
  funded: GammaDeposit[]
  owners: ReadonlyMap<string, string | null> | null
  borrowed: GammaDeposit | null
  /** gamma the account holds at no key: its own, with no cap */
  held?: bigint
}): (IBalance & { values: AmountWithLabel<string>[] }) | null => {
  const values = funded
    .filter(({ balance }) => balance > 0n)
    .map((deposit): AmountWithLabel<string> => {
      const { hotkey, balance } = deposit
      return {
        type: "reserved",
        label: `${DEPOSIT_LABEL_PREFIX}${hotkey}`,
        amount: balance.toString(),
        meta: {
          type: "gamma-deposit",
          hotkey,
          ownership: getOwnership(address, hotkey, owners),
          ...toAmountMeta(deposit),
        } satisfies GammaDepositMeta,
      }
    })
  if (borrowed && borrowed.balance > 0n)
    values.push({
      type: "extra",
      label: `${BORROWED_LABEL_PREFIX}${borrowed.coldkey}`,
      amount: borrowed.balance.toString(),
      meta: {
        type: "gamma-borrowed",
        lender: borrowed.coldkey,
        ...toAmountMeta(borrowed),
      } satisfies GammaBorrowedMeta,
    })
  if (held > 0n) values.push({ type: "free", label: "free", amount: held.toString() })
  if (!values.length) return null

  return {
    source: MODULE_TYPE,
    status: "live",
    address,
    tokenId,
    networkId: parseSubGammaTokenId(tokenId).networkId,
    values,
  }
}

const isGammaDepositMeta = (meta: unknown): meta is GammaDepositMeta =>
  (meta as GammaDepositMeta | undefined)?.type === "gamma-deposit"

const isGammaBorrowedMeta = (meta: unknown): meta is GammaBorrowedMeta =>
  (meta as GammaBorrowedMeta | undefined)?.type === "gamma-borrowed"

const toAmounts = (
  amount: string,
  meta: Pick<GammaDepositMeta, "spendable" | "dailySpendCap">
): GammaAmounts => ({
  balance: BigInt(amount),
  spendable: BigInt(meta.spendable),
  dailySpendCap: meta.dailySpendCap === null ? null : BigInt(meta.dailySpendCap),
})

export const getGammaPositions = (balance: Pick<IBalance, "values">) => {
  let held = 0n
  const deposits: GammaDepositView[] = []
  let borrowed: GammaBorrowedView | null = null

  for (const { type, amount, meta } of balance.values ?? []) {
    if (type === "free") held += BigInt(amount)
    else if (type === "reserved" && isGammaDepositMeta(meta)) {
      const amounts = toAmounts(amount, meta)
      deposits.push({
        hotkey: meta.hotkey,
        ...amounts,
        status: getStatus(amounts),
        ownership: meta.ownership,
      })
    } else if (type === "extra" && isGammaBorrowedMeta(meta)) {
      const amounts = toAmounts(amount, meta)
      borrowed = { lender: meta.lender, ...amounts, status: getStatus(amounts) }
    }
  }

  return { held, deposits, borrowed }
}

export const hasCurrentGammaPositions = (balance: IBalance) =>
  balance.source !== MODULE_TYPE ||
  !balance.values?.some(
    ({ type, meta }) => isGammaDepositMeta(meta) && (type !== "reserved" || !meta.ownership)
  )
