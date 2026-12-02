import { toHex } from "@polkadot-api/utils"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import {
  compactMetadata,
  encodeMetadata,
  getStorageKeyPrefix,
  parseMetadataRpc,
} from "@talismn/scale"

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
 * changes. A read or a call that is not pinned to `AT` throws.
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
  const state = { deposits, owners, specVersion }
  const requests: unknown[][] = []
  const subscriptions = new Set<Subscription>()
  let isFailing = (_request: unknown[]): boolean => false

  const readKey = (key: string): { words: string; value: () => string | null } => {
    if (key.startsWith(DEPOSIT_PREFIX)) {
      const [netuid, hotkey] = depositStorage.keys.dec(key) as [number, string]
      return {
        words: `deposit ${netuid} ${hotkey}`,
        value: () => {
          const deposit = state.deposits.find((d) => d.netuid === netuid && d.hotkey === hotkey)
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
        value: () => {
          const keys = state.deposits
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
        value: () => {
          const owner = state.owners[hotkey]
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
      const value = readKey(key).value()
      if (subscription.pushed.has(key) && subscription.pushed.get(key) === value) return []
      subscription.pushed.set(key, value)
      return [[key, value]]
    })
    if (changes.length) subscription.callback(null, { block: AT, changes })
  }

  const connector = {
    send: async (_networkId: string, method: string, params: unknown[]) => {
      if (method === "chain_getBlockHash") {
        record([method])
        return AT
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
        return [{ block: AT, changes: keys.map(({ key, value }) => [key, value()]) }]
      }
      if (method === "state_call") {
        pinned(params[2])
        if (params[0] === "Metadata_metadata_at_version") {
          record([params[0]])
          return metadata()
        }
        if (params[0] === "GammaRuntimeApi_get_gamma_deposits_for_coldkey") {
          const [coldkey] = fundedCall.args.dec(params[1] as string) as [string]
          record(["get_gamma_deposits_for_coldkey", coldkey])
          return toHex(
            fundedCall.value.enc(
              state.deposits.filter((d) => d.coldkey === coldkey).map(fundedInfo)
            )
          )
        }
        if (params[0] === "GammaRuntimeApi_get_gamma_deposit") {
          const [netuid, hotkey] = borrowedCall.args.dec(params[1] as string) as [number, string]
          record(["get_gamma_deposit", netuid, hotkey])
          const deposit = state.deposits.find((d) => d.netuid === netuid && d.hotkey === hotkey)
          return toHex(borrowedCall.value.enc(deposit && fundedInfo(deposit)))
        }
      }
      throw new Error(`unexpected ${method} ${params[0]}`)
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
    set: (change: Partial<typeof state>) => {
      Object.assign(state, change)
      for (const subscription of subscriptions) push(subscription)
    },
    /** Makes every request that matches fail with "rpc down". */
    failOn: (matches: (request: unknown[]) => boolean) => {
      isFailing = matches
    },
    /** Fails every subscription the way a connector reports a lost endpoint. */
    failSubscriptions: (error: Error) => {
      for (const subscription of subscriptions) subscription.callback(error, null)
    },
  }
}
