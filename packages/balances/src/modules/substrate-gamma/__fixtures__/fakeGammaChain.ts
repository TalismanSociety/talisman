import { AccountId } from "@polkadot-api/substrate-bindings"
import { fromHex, toHex } from "@polkadot-api/utils"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import {
  compactMetadata,
  encodeMetadata,
  getStorageKeyPrefix,
  parseMetadataRpc,
} from "@talismn/scale"
import { Bytes, Option } from "scale-ts"

import { fixtureHex, fixtureJson, type StorageChangeSet } from "./index"

export const AT = "0x2222222222222222222222222222222222222222222222222222222222222222"

export type ChainDeposit = {
  netuid: number
  hotkey: string
  /** the funder */
  coldkey: string
  balance: bigint
  /** defaults to the balance */
  spendable?: bigint
  cap?: bigint
  bucket?: [bigint, bigint]
}

const PALLET = "SubtensorModule"
const { builder } = parseMetadataRpc(fixtureHex("metadata-497.scale.gz"))
const depositStorage = builder.buildStorage(PALLET, "GammaDeposits")
const fundedKeysStorage = builder.buildStorage(PALLET, "ColdkeyGammaHotkeys")
const ownerStorage = builder.buildStorage(PALLET, "Owner")
const fundedCall = builder.buildRuntimeCall("GammaRuntimeApi", "get_gamma_deposits_for_coldkey")
const borrowedCall = builder.buildRuntimeCall("GammaRuntimeApi", "get_gamma_deposit")

const DEPOSIT_PREFIX = getStorageKeyPrefix(PALLET, "GammaDeposits")
const FUNDED_KEYS_PREFIX = getStorageKeyPrefix(PALLET, "ColdkeyGammaHotkeys")
const OWNER_PREFIX = getStorageKeyPrefix(PALLET, "Owner")

/** The deposits in a recorded `get_gamma_deposits_for_coldkey` response of spec 497 */
export const recordedDeposits = (coldkey: string): ChainDeposit[] =>
  (
    fundedCall.value.dec(fixtureHex(`497.${coldkey}.bin.gz`)) as {
      netuid: number
      hotkey: string
      deposit: {
        coldkey: string
        balance: bigint
        daily_spend_cap?: { cap: bigint; bucket: [bigint, bigint] }
      }
      spendable: bigint
    }[]
  ).map(({ netuid, hotkey, deposit, spendable }) => ({
    netuid,
    hotkey,
    coldkey: deposit.coldkey,
    balance: deposit.balance,
    spendable,
    cap: deposit.daily_spend_cap?.cap,
    bucket: deposit.daily_spend_cap?.bucket,
  }))

/** The key owners recorded with the deposits of these coldkeys, by key */
export const recordedOwnerLinks = (coldkeys: string[]): Record<string, string> =>
  Object.fromEntries(
    coldkeys.flatMap((coldkey) =>
      fixtureJson<StorageChangeSet[]>(`497.${coldkey}.owners.json.gz`)[0].changes.flatMap(
        ([key, value]) =>
          value
            ? [
                [
                  (ownerStorage.keys.dec(key) as [string])[0],
                  ownerStorage.value.dec(value) as string,
                ],
              ]
            : []
      )
    )
  )

export const metadataAtVersion = (name: string) =>
  toHex(Option(Bytes()).enc(fromHex(fixtureHex(name))))

/** Spec 497 gamma mini-metadata that keeps only these `SubtensorModule` storage items */
export const gammaMetadataWith = (items: string[]) => {
  const { metadata, unifiedMetadata } = parseMetadataRpc(fixtureHex("metadata-497.scale.gz"))
  compactMetadata(
    metadata,
    [{ pallet: PALLET, items }],
    [
      {
        runtimeApi: "GammaRuntimeApi",
        methods:
          unifiedMetadata.apis
            .find(({ name }) => name === "GammaRuntimeApi")
            ?.methods.map(({ name }) => name) ?? [],
      },
    ]
  )
  return encodeMetadata(metadata)
}

const storedCap = ({ cap, bucket }: ChainDeposit) =>
  cap === undefined ? undefined : { cap, bucket: bucket ?? [0n, 0n] }

type Subscription = {
  keys: string[]
  pushed: Map<string, string | null>
  callback: (error: Error | null, result: unknown) => void
}

/**
 * A chain that holds gamma deposits and key owners, behind a connector that records every request
 * in words. It answers storage reads, storage subscriptions and both gamma runtime calls from the
 * same deposits. It pushes a subscription's every value first, then only the values a `set`
 * changes. A read or a call that is not pinned to `AT` throws. While `holdBestBlock` is on, reads
 * and calls answer from the chain as it was, the way a best block behind a pushed change does. A
 * stalled gamma runtime call is recorded when it is sent and answers only on `release`.
 */
export const fakeGammaChain = ({
  deposits = [],
  owners = {},
  specVersion = 497,
  metadata = (): string => {
    throw new Error("metadata unavailable")
  },
}: {
  deposits?: ChainDeposit[]
  owners?: Record<string, string>
  specVersion?: number
  metadata?: () => string
} = {}) => {
  type State = { deposits: ChainDeposit[]; owners: Record<string, string>; specVersion: number }
  const state: State = { deposits, owners, specVersion }
  let heldBestBlock: State | null = null
  const bestBlock = () => heldBestBlock ?? state
  const requests: unknown[][] = []
  const subscriptions = new Set<Subscription>()
  let isFailing = (_request: unknown[]): boolean => false
  let isStalled = (_request: unknown[]): boolean => false
  const stalled: (() => void)[] = []
  let callsInFlight = 0
  let peakCallsInFlight = 0

  const readKey = (key: string): { words: string; value: (from: State) => string | null } => {
    if (key.startsWith(DEPOSIT_PREFIX)) {
      const [netuid, hotkey] = depositStorage.keys.dec(key) as [number, string]
      return {
        words: `deposit ${netuid} ${hotkey}`,
        value: (from) => {
          const deposit = from.deposits.find((d) => d.netuid === netuid && d.hotkey === hotkey)
          return deposit
            ? toHex(
                depositStorage.value.enc({
                  coldkey: deposit.coldkey,
                  balance: deposit.balance,
                  daily_spend_cap: storedCap(deposit),
                })
              )
            : null
        },
      }
    }
    if (key.startsWith(FUNDED_KEYS_PREFIX)) {
      const [netuid, coldkey] = fundedKeysStorage.keys.dec(key) as [number, string]
      return {
        words: `funded keys ${netuid} ${coldkey}`,
        value: (from) => {
          const keys = from.deposits
            .filter((d) => d.netuid === netuid && d.coldkey === coldkey)
            .map((d) => d.hotkey)
          return keys.length ? toHex(fundedKeysStorage.value.enc(keys)) : null
        },
      }
    }
    if (key.startsWith(OWNER_PREFIX)) {
      const [hotkey] = ownerStorage.keys.dec(key) as [string]
      return {
        words: `owner ${hotkey}`,
        value: (from) => {
          const owner = from.owners[hotkey]
          return owner ? toHex(ownerStorage.value.enc(owner)) : null
        },
      }
    }
    throw new Error(`unexpected storage key ${key}`)
  }

  const record = (request: unknown[]) => {
    requests.push(request)
    if (isFailing(request)) throw new Error("rpc down")
  }

  const runtimeCall = async (request: unknown[]) => {
    record(request)
    if (isStalled(request)) await new Promise<void>((resolve) => stalled.push(resolve))
  }

  const pinned = (at: unknown) => {
    if (at !== AT) throw new Error(`request is not pinned to the best block: ${at}`)
  }

  const fundedInfo = (deposit: ChainDeposit) => ({
    netuid: deposit.netuid,
    hotkey: deposit.hotkey,
    deposit: {
      coldkey: deposit.coldkey,
      balance: deposit.balance,
      daily_spend_cap: storedCap(deposit),
    },
    spendable: deposit.spendable ?? deposit.balance,
  })

  const push = (subscription: Subscription) => {
    const changes = subscription.keys.flatMap((key): [string, string | null][] => {
      const value = readKey(key).value(state)
      if (subscription.pushed.has(key) && subscription.pushed.get(key) === value) return []
      subscription.pushed.set(key, value)
      return [[key, value]]
    })
    if (changes.length) subscription.callback(null, { block: AT, changes })
  }

  const answer = async (method: string, params: unknown[]) => {
    if (method === "chain_getBlockHash") {
      record([method])
      return AT
    }
    if (method === "state_getRuntimeVersion") {
      record([method])
      pinned(params[0])
      return { specVersion: bestBlock().specVersion }
    }
    if (method === "state_queryStorageAt") {
      const keys = (params[0] as string[]).map((key) => ({ key, ...readKey(key) }))
      record([method, ...keys.map(({ words }) => words)])
      pinned(params[1])
      return [{ block: AT, changes: keys.map(({ key, value }) => [key, value(bestBlock())]) }]
    }
    if (method === "state_call") {
      pinned(params[2])
      if (params[0] === "Metadata_metadata_at_version") {
        record([params[0]])
        return metadata()
      }
      if (params[0] === "GammaRuntimeApi_get_gamma_deposits_for_coldkey") {
        const [coldkey] = fundedCall.args.dec(params[1] as string) as [string]
        await runtimeCall(["get_gamma_deposits_for_coldkey", coldkey])
        return toHex(
          fundedCall.value.enc(
            bestBlock()
              .deposits.filter((d) => d.coldkey === coldkey)
              .map(fundedInfo)
          )
        )
      }
      if (params[0] === "GammaRuntimeApi_get_gamma_deposit") {
        const [netuid, hotkey] = borrowedCall.args.dec(params[1] as string) as [number, string]
        await runtimeCall(["get_gamma_deposit", netuid, hotkey])
        const deposit = bestBlock().deposits.find((d) => d.netuid === netuid && d.hotkey === hotkey)
        return toHex(borrowedCall.value.enc(deposit && fundedInfo(deposit)))
      }
    }
    throw new Error(`unexpected ${method} ${params[0]}`)
  }

  const connector = {
    send: async (_networkId: string, method: string, params: unknown[]) => {
      const isGammaCall = method === "state_call" && String(params[0]).startsWith("GammaRuntimeApi")
      if (isGammaCall) peakCallsInFlight = Math.max(peakCallsInFlight, ++callsInFlight)
      try {
        return await answer(method, params)
      } finally {
        if (isGammaCall) callsInFlight--
      }
    },
    subscribe: async (
      _networkId: string,
      method: string,
      _responseMethod: string,
      params: unknown[],
      callback: Subscription["callback"]
    ) => {
      const keys = params[0] as string[]
      record([method, ...keys.map((key) => readKey(key).words)])
      const subscription: Subscription = { keys, pushed: new Map(), callback }
      subscriptions.add(subscription)
      queueMicrotask(() => push(subscription))
      return (unsubscribeMethod: string) => {
        requests.push([unsubscribeMethod])
        subscriptions.delete(subscription)
      }
    },
  } as unknown as IChainConnectorDot

  return {
    connector,
    /** Takes the requests recorded since the last call. */
    takeRequests: () => requests.splice(0),
    /** Changes the chain, then pushes the changed values to the subscriptions. */
    set: (change: Partial<State>) => {
      Object.assign(state, change)
      for (const subscription of subscriptions) push(subscription)
    },
    /** Makes every request that matches fail with "rpc down". */
    failOn: (matches: (request: unknown[]) => boolean) => {
      isFailing = matches
    },
    /** Holds the gamma runtime calls that match unanswered until `release`. */
    stall: (matches: (request: unknown[]) => boolean) => {
      isStalled = matches
    },
    /** Answers the held calls, and holds no more. */
    release: () => {
      isStalled = () => false
      for (const resolve of stalled.splice(0)) resolve()
    },
    /** The most gamma runtime calls that were sent and not yet answered at one time */
    peakCallsInFlight: () => peakCallsInFlight,
    holdBestBlock: (hold: boolean) => {
      heldBestBlock = hold ? { ...state } : null
    },
    /** Pushes every value of every subscription again, as a reconnected endpoint does. */
    reconnect: () => {
      for (const subscription of subscriptions) {
        subscription.pushed.clear()
        push(subscription)
      }
    },
    /** Fails every subscription the way a connector reports a lost endpoint. */
    failSubscriptions: (error: Error) => {
      for (const subscription of subscriptions) subscription.callback(error, null)
    },
  }
}

const fakeAccount = (seed: number) => AccountId().dec(new Uint8Array(32).fill(seed))

/**
 * 15 accounts on subnet 51. 5 fund their own address. The first of those also funds a borrower of
 * the 15, and the second funds an API key outside them. A lender outside them funds a second
 * borrower.
 */
export const fifteenGammaAccounts = () => {
  const accounts = Array.from({ length: 15 }, (_, i) => fakeAccount(i + 1))
  const funders = accounts.slice(0, 5)
  const borrowers = accounts.slice(5, 7)
  const apiKey = fakeAccount(17)
  const deposits: ChainDeposit[] = [
    ...funders.map((funder) => ({ netuid: 51, hotkey: funder, coldkey: funder, balance: 5n })),
    { netuid: 51, hotkey: borrowers[0], coldkey: funders[0], balance: 7n },
    { netuid: 51, hotkey: borrowers[1], coldkey: fakeAccount(16), balance: 7n },
    { netuid: 51, hotkey: apiKey, coldkey: funders[1], balance: 9n },
  ]
  return { accounts, funders, borrowers, apiKey, newKey: fakeAccount(18), deposits }
}
