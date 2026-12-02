import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { isSs58Address } from "@talismn/crypto"
import { isEqual, uniq } from "lodash-es"
import {
  combineLatest,
  distinctUntilChanged,
  filter,
  map,
  type Observable,
  shareReplay,
  switchMap,
} from "rxjs"
import z from "zod/v4"

import log from "../../log"
import { fetchRpcQueryPack, getRpcQueryPack$, hasStorageItem, type RpcQueryPack } from "../shared"
import { parseMetadataRpcCached } from "../shared/parseMetadataRpcCached"
import {
  COLDKEY_GAMMA_HOTKEYS,
  GAMMA_DEPOSITS,
  type GammaDepositSlot,
  OWNER,
  PALLET,
  StoredDepositSchema,
} from "./chain"

/** One requested (gamma token, account) */
export type GammaPair = { netuid: number; account: string }

export const gammaSlotId = (netuid: number, key: string) => `${netuid}:${key}`

export type StoredGammaDeposit = { raw: `0x${string}`; coldkey: string; balance: bigint }

/** What storage holds for the requested pairs at one block. The maps are keyed by `gammaSlotId`. */
export type GammaStorage = {
  /** The keys each pair funds. `null`: the metadata has no funder index, so nobody knows. */
  fundedKeys: ReadonlyMap<string, string[]> | null
  /** The deposit on each pair's own address and on every funded key */
  deposits: ReadonlyMap<string, StoredGammaDeposit | null>
  /** The coldkey each funded key is linked to, `null` when linked to none. `null`: not readable. */
  owners: ReadonlyMap<string, string | null> | null
}

type Connection = { connector: IChainConnectorDot; networkId: string; metadataRpc: `0x${string}` }

const joinQueries = <A, B>(a: RpcQueryPack<A>, b: RpcQueryPack<B>): RpcQueryPack<[A, B]> => ({
  stateKeys: [...a.stateKeys, ...b.stateKeys],
  decodeResult: (values) => [
    a.decodeResult(values.slice(0, a.stateKeys.length)),
    b.decodeResult(values.slice(a.stateKeys.length)),
  ],
})

const depositsQuery = (
  metadataRpc: `0x${string}`,
  slots: GammaDepositSlot[]
): RpcQueryPack<GammaStorage["deposits"]> => {
  const storage = parseMetadataRpcCached(metadataRpc).builder.buildStorage(PALLET, GAMMA_DEPOSITS)
  return {
    stateKeys: slots.map(({ netuid, hotkey }) => storage.keys.enc(netuid, hotkey) as `0x${string}`),
    decodeResult: (values) =>
      new Map(
        slots.map(({ netuid, hotkey }, i) => {
          const raw = values[i]
          if (!raw) return [gammaSlotId(netuid, hotkey), null]
          const { coldkey, balance } = StoredDepositSchema.parse(storage.value.dec(raw))
          return [gammaSlotId(netuid, hotkey), { raw, coldkey, balance }]
        })
      ),
  }
}

const FundedKeysSchema = z.array(z.string())

const networksWithoutFunderIndex = new Set<string>()

const fundedKeysQuery = (
  networkId: string,
  metadataRpc: `0x${string}`,
  pairs: GammaPair[]
): RpcQueryPack<GammaStorage["fundedKeys"]> => {
  const { unifiedMetadata, builder } = parseMetadataRpcCached(metadataRpc)
  if (!hasStorageItem(unifiedMetadata, PALLET, COLDKEY_GAMMA_HOTKEYS)) {
    if (!networksWithoutFunderIndex.has(networkId))
      log.warn(
        `No ${PALLET}.${COLDKEY_GAMMA_HOTKEYS} in the gamma metadata of ${networkId}: every account's deposits are polled`
      )
    networksWithoutFunderIndex.add(networkId)
    return { stateKeys: [], decodeResult: () => null }
  }

  const storage = builder.buildStorage(PALLET, COLDKEY_GAMMA_HOTKEYS)
  return {
    stateKeys: pairs.map(
      ({ netuid, account }) => storage.keys.enc(netuid, account) as `0x${string}`
    ),
    decodeResult: (values) =>
      new Map(
        pairs.map(({ netuid, account }, i) => {
          const raw = values[i]
          return [
            gammaSlotId(netuid, account),
            raw ? FundedKeysSchema.parse(storage.value.dec(raw)) : [],
          ]
        })
      ),
  }
}

const networksWithoutOwner = new Set<string>()

const warnOwnersUnread = (networkId: string, err: unknown) =>
  log.warn(`Failed to read gamma API key owners on ${networkId}: no deposit shows as lent`, { err })

/** The owners only decide the lent label, so an unreadable owner never fails a balance. */
const ownersQuery = (
  networkId: string,
  metadataRpc: `0x${string}`,
  keys: string[]
): RpcQueryPack<GammaStorage["owners"]> => {
  const { unifiedMetadata, builder } = parseMetadataRpcCached(metadataRpc)
  if (!hasStorageItem(unifiedMetadata, PALLET, OWNER)) {
    if (!networksWithoutOwner.has(networkId))
      log.warn(
        `No ${PALLET}.${OWNER} in the gamma metadata of ${networkId}: no deposit shows as lent`
      )
    networksWithoutOwner.add(networkId)
    return { stateKeys: [], decodeResult: () => null }
  }

  const storage = builder.buildStorage(PALLET, OWNER)
  return {
    stateKeys: keys.map((key) => storage.keys.enc(key) as `0x${string}`),
    decodeResult: (values) => {
      try {
        return new Map(
          keys.map((key, i) => {
            const raw = values[i]
            if (!raw) return [key, null]
            const owner: unknown = storage.value.dec(raw)
            if (typeof owner !== "string" || !isSs58Address(owner))
              throw new Error(`${PALLET}.${OWNER} of ${key} is not an address`)
            return [key, owner]
          })
        )
      } catch (err) {
        warnOwnersUnread(networkId, err)
        return null
      }
    },
  }
}

type Stage1 = Pick<GammaStorage, "fundedKeys" | "deposits">
type Stage2 = Pick<GammaStorage, "deposits" | "owners">

/** The funder index and the own-address deposit of every pair */
const stage1Query = (
  { networkId, metadataRpc }: Connection,
  pairs: GammaPair[]
): RpcQueryPack<Stage1> => {
  const query = joinQueries(
    fundedKeysQuery(networkId, metadataRpc, pairs),
    depositsQuery(
      metadataRpc,
      pairs.map(({ netuid, account }) => ({ netuid, hotkey: account }))
    )
  )
  return {
    ...query,
    decodeResult: (values) => {
      const [fundedKeys, deposits] = query.decodeResult(values)
      return { fundedKeys, deposits }
    },
  }
}

/** The deposits on the funded keys that stage 1 does not hold, and the owner of every funded key */
const stage2Query = (
  { networkId, metadataRpc }: Connection,
  pairs: GammaPair[],
  fundedKeys: GammaStorage["fundedKeys"]
): RpcQueryPack<Stage2> => {
  const inStage1 = new Set(pairs.map(({ netuid, account }) => gammaSlotId(netuid, account)))
  const funded = pairs.flatMap(({ netuid, account }) =>
    (fundedKeys?.get(gammaSlotId(netuid, account)) ?? []).map((hotkey) => ({ netuid, hotkey }))
  )
  const query = joinQueries(
    depositsQuery(
      metadataRpc,
      funded.filter(({ netuid, hotkey }) => !inStage1.has(gammaSlotId(netuid, hotkey)))
    ),
    ownersQuery(networkId, metadataRpc, uniq(funded.map(({ hotkey }) => hotkey)))
  )
  return {
    ...query,
    decodeResult: (values) => {
      const [deposits, owners] = query.decodeResult(values)
      return { deposits, owners }
    },
  }
}

const joinStages = (stage1: Stage1, stage2: Stage2): GammaStorage => ({
  fundedKeys: stage1.fundedKeys,
  deposits: new Map([...stage1.deposits, ...stage2.deposits]),
  owners: stage2.owners,
})

/** Reads both stages at one block, in two requests. */
export const readGammaStorage = async (
  connection: Connection & { at: `0x${string}` },
  pairs: GammaPair[]
): Promise<GammaStorage> => {
  const { connector, networkId, at } = connection
  const [stage1] = await fetchRpcQueryPack(
    connector,
    networkId,
    [stage1Query(connection, pairs)],
    at
  )
  try {
    const [stage2] = await fetchRpcQueryPack(
      connector,
      networkId,
      [stage2Query(connection, pairs, stage1.fundedKeys)],
      at
    )
    return joinStages(stage1, stage2)
  } catch (err) {
    warnOwnersUnread(networkId, err)
    return joinStages(stage1, { deposits: new Map(), owners: null })
  }
}

/**
 * Subscribes to both stages. The chain pushes every value first, then only the changes. Stage 2
 * is subscribed again only when the funded keys change.
 */
export const watchGammaStorage = (
  connection: Connection,
  pairs: GammaPair[]
): Observable<GammaStorage> => {
  const { connector, networkId } = connection
  const stage1$ = getRpcQueryPack$(connector, networkId, [stage1Query(connection, pairs)]).pipe(
    map(([stage1]) => stage1),
    shareReplay({ bufferSize: 1, refCount: true })
  )
  const stage2$ = stage1$.pipe(
    map(({ fundedKeys }) => fundedKeys),
    distinctUntilChanged(isEqual),
    switchMap((fundedKeys) =>
      getRpcQueryPack$(connector, networkId, [stage2Query(connection, pairs, fundedKeys)]).pipe(
        map(([stage2]) => ({ fundedKeys, ...stage2 }))
      )
    )
  )
  return combineLatest([stage1$, stage2$]).pipe(
    // Until stage 2 follows a changed index, its owners do not cover the new keys.
    filter(([stage1, stage2]) => isEqual(stage1.fundedKeys, stage2.fundedKeys)),
    map(([stage1, stage2]) => joinStages(stage1, stage2))
  )
}

/** For a chain without the funder index, where the funded keys come from the runtime call. */
export const readGammaKeyOwners = async (
  { connector, networkId, metadataRpc, at }: Connection & { at: `0x${string}` },
  keys: string[]
): Promise<GammaStorage["owners"]> => {
  try {
    const [owners] = await fetchRpcQueryPack(
      connector,
      networkId,
      [ownersQuery(networkId, metadataRpc, keys)],
      at
    )
    return owners
  } catch (err) {
    warnOwnersUnread(networkId, err)
    return null
  }
}
