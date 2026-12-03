import { AccountId } from "@polkadot-api/substrate-bindings"
import { fromHex, toHex } from "@polkadot-api/utils"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import {
  compactMetadata,
  decAnyMetadata,
  encodeMetadata,
  getStorageKeyPrefix,
  parseMetadataRpc,
} from "@talismn/scale"
import { Bytes, Option } from "scale-ts"

import { fixtureHex, fixtureJson } from "./index"

export const AT = "0x2222222222222222222222222222222222222222222222222222222222222222"

export type ChainDeposit = {
  netuid: number
  hotkey: string
  /** the funder */
  coldkey: string
  balance: bigint
  cap?: bigint
  /** [available, block] */
  bucket?: [bigint, bigint]
}

const PALLET = "SubtensorModule"
const { builder } = parseMetadataRpc(fixtureHex("metadata-498.scale.gz"))
const depositStorage = builder.buildStorage(PALLET, "GammaDeposits")
const fundedKeysStorage = builder.buildStorage(PALLET, "ColdkeyGammaHotkeys")
const ownerStorage = builder.buildStorage(PALLET, "Owner")
const heldStorage = builder.buildStorage(PALLET, "GammaBalances")

const DEPOSIT_PREFIX = getStorageKeyPrefix(PALLET, "GammaDeposits")
const FUNDED_KEYS_PREFIX = getStorageKeyPrefix(PALLET, "ColdkeyGammaHotkeys")
const OWNER_PREFIX = getStorageKeyPrefix(PALLET, "Owner")
const HELD_PREFIX = getStorageKeyPrefix(PALLET, "GammaBalances")

/** Finney gamma recorded at three blocks by `apps/balances-bench/src/gammaFixtures.ts` */
export const RECORDINGS = [
  "gamma.497.9597631.json.gz",
  "gamma.497.9606570.json.gz",
  "gamma.498.9639836.json.gz",
] as const

type Recording = {
  now: number
  deposits: { key: string; value: string; spendable: string }[]
  owners: [string, string | null][]
}

type StoredValue = {
  coldkey: string
  balance: bigint
  daily_spend_cap?: { cap: bigint; bucket: [bigint, bigint] }
}

/** The deposits a recording kept, each with the spendable amount the runtime reported for it */
export const recordedDeposits = (name: (typeof RECORDINGS)[number]) => {
  const { now, deposits } = fixtureJson<Recording>(name)
  return deposits.map(({ key, value, spendable }) => {
    const [netuid, hotkey] = depositStorage.keys.dec(key) as [number, string]
    return {
      netuid,
      hotkey,
      now: BigInt(now),
      value: depositStorage.value.dec(value) as StoredValue,
      runtimeSpendable: BigInt(spendable),
    }
  })
}

/** The chain as a recording holds it: its deposits, its key owners and its block number */
export const recordedChain = (name: (typeof RECORDINGS)[number]) => {
  const { now, owners } = fixtureJson<Recording>(name)
  return {
    deposits: recordedDeposits(name).map(
      ({ netuid, hotkey, value: { coldkey, balance, daily_spend_cap } }): ChainDeposit => ({
        netuid,
        hotkey,
        coldkey,
        balance,
        cap: daily_spend_cap?.cap,
        bucket: daily_spend_cap?.bucket,
      })
    ),
    owners: Object.fromEntries(
      owners.flatMap(([key, value]) =>
        value
          ? [[(ownerStorage.keys.dec(key) as [string])[0], ownerStorage.value.dec(value) as string]]
          : []
      )
    ),
    blockNumber: BigInt(now),
  }
}

export const metadataAtVersion = (name: string) =>
  toHex(Option(Bytes()).enc(fromHex(fixtureHex(name))))

/** Spec 498 gamma mini-metadata that keeps only these `SubtensorModule` storage items */
export const gammaMetadataWith = (items: string[]) => {
  const { metadata } = parseMetadataRpc(fixtureHex("metadata-498.scale.gz"))
  compactMetadata(metadata, [{ pallet: PALLET, items }], [])
  return encodeMetadata(metadata)
}

/** The metadata with `Owner` values typed u64, so no owner decodes to an address */
export const metadataWithU64Owner = (metadataRpc: `0x${string}`) => {
  const metadata = decAnyMetadata(metadataRpc)
  if (metadata.metadata.tag !== "v15") throw new Error("expected v15 metadata")
  const { lookup, pallets } = metadata.metadata.value
  const u64 = lookup.find(({ def }) => def.tag === "primitive" && def.value.tag === "u64")
  const owner = pallets
    .find(({ name }) => name === "SubtensorModule")
    ?.storage?.items.find(({ name }) => name === "Owner")
  if (!u64 || owner?.type.tag !== "map") throw new Error("Owner or u64 not found")
  owner.type.value.value = u64.id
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
 * A chain that holds gamma deposits, key owners and held gamma at a block number, behind a
 * connector that records every request in words. It answers storage reads, storage and runtime
 * version subscriptions, and block headers. It pushes a subscription's every value first, then
 * only the values a `set` changes. A read that is not pinned to `AT` throws.
 */
export const fakeGammaChain = ({
  deposits = [],
  owners = {},
  held = {},
  specVersion = 498,
  blockNumber = 1000n,
  metadata = (): string => {
    throw new Error("metadata unavailable")
  },
}: {
  deposits?: ChainDeposit[]
  owners?: Record<string, string>
  /** by `${netuid}:${account}` */
  held?: Record<string, bigint>
  specVersion?: number
  blockNumber?: bigint
  metadata?: () => string
} = {}) => {
  type State = {
    deposits: ChainDeposit[]
    owners: Record<string, string>
    held: Record<string, bigint>
    specVersion: number
    blockNumber: bigint
  }
  const state: State = { deposits, owners, held, specVersion, blockNumber }
  const requests: unknown[][] = []
  const subscriptions = new Set<Subscription>()
  const runtimeVersionSubscriptions = new Map<Subscription["callback"], number>()
  let isFailing = (_request: unknown[]): boolean => false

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
    if (key.startsWith(HELD_PREFIX)) {
      const [netuid, account] = heldStorage.keys.dec(key) as [number, string]
      return {
        words: `held ${netuid} ${account}`,
        value: (from) => {
          const amount = from.held[`${netuid}:${account}`]
          return amount ? toHex(heldStorage.value.enc(amount)) : null
        },
      }
    }
    throw new Error(`unexpected storage key ${key}`)
  }

  const record = (request: unknown[]) => {
    requests.push(request)
    if (isFailing(request)) throw new Error("rpc down")
  }

  const pinned = (at: unknown) => {
    if (at !== AT) throw new Error(`request is not pinned to the best block: ${at}`)
  }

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
    if (method === "chain_getHeader") {
      record([method, ...params.map(() => "at")])
      if (params.length) pinned(params[0])
      return { number: `0x${state.blockNumber.toString(16)}` }
    }
    if (method === "state_getRuntimeVersion") {
      record([method])
      pinned(params[0])
      return { specVersion: state.specVersion }
    }
    if (method === "state_queryStorageAt") {
      const keys = (params[0] as string[]).map((key) => ({ key, ...readKey(key) }))
      record([method, ...keys.map(({ words }) => words)])
      pinned(params[1])
      return [{ block: AT, changes: keys.map(({ key, value }) => [key, value(state)]) }]
    }
    if (method === "state_call" && params[0] === "Metadata_metadata_at_version") {
      pinned(params[2])
      record([params[0]])
      return metadata()
    }
    throw new Error(`unexpected ${method} ${params[0]}`)
  }

  const connector = {
    send: (_networkId: string, method: string, params: unknown[]) => answer(method, params),
    subscribe: async (
      _networkId: string,
      method: string,
      _responseMethod: string,
      params: unknown[],
      callback: Subscription["callback"]
    ) => {
      if (method === "state_subscribeRuntimeVersion") {
        record([method])
        runtimeVersionSubscriptions.set(callback, state.specVersion)
        queueMicrotask(() => callback(null, { specVersion: state.specVersion }))
        return (unsubscribeMethod: string) => {
          requests.push([unsubscribeMethod])
          runtimeVersionSubscriptions.delete(callback)
        }
      }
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
      for (const [callback, specVersion] of runtimeVersionSubscriptions)
        if (specVersion !== state.specVersion) {
          runtimeVersionSubscriptions.set(callback, state.specVersion)
          callback(null, { specVersion: state.specVersion })
        }
      for (const subscription of subscriptions) push(subscription)
    },
    /** Makes every request that matches fail with "rpc down". */
    failOn: (matches: (request: unknown[]) => boolean) => {
      isFailing = matches
    },
    /** Pushes every value of every subscription again, as a reconnected endpoint does. */
    reconnect: () => {
      for (const subscription of subscriptions) {
        subscription.pushed.clear()
        push(subscription)
      }
    },
    /** Fails the subscriptions to a matching key the way a connector reports a lost endpoint. */
    failSubscriptions: (error: Error, matches = (_words: string) => true) => {
      for (const subscription of subscriptions)
        if (subscription.keys.some((key) => matches(readKey(key).words)))
          subscription.callback(error, null)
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
