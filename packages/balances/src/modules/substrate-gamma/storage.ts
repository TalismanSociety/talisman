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
import { fetchRpcQueryPack, getRpcQueryPack$, type RpcQueryPack } from "../shared"
import { parseMetadataRpcCached } from "../shared/parseMetadataRpcCached"
import {
  COLDKEY_GAMMA_HOTKEYS,
  GAMMA_BALANCES,
  GAMMA_DEPOSITS,
  OWNER,
  PALLET,
  type StoredGammaDeposit,
  toStoredGammaDeposit,
} from "./chain"

/** One requested (gamma token, account) */
export type GammaPair = { netuid: number; account: string }

export const gammaSlotId = (netuid: number, key: string) => `${netuid}:${key}`

/** What storage holds for the requested pairs at one block. The maps are keyed by `gammaSlotId`. */
export type GammaStorage = {
  /** The keys each pair funds */
  fundedKeys: ReadonlyMap<string, string[]>
  /** The deposit on each pair's own address and on every funded key */
  deposits: ReadonlyMap<string, StoredGammaDeposit | null>
  /** The coldkey each funded key is linked to, `null` when linked to none. `null`: not readable. */
  owners: ReadonlyMap<string, string | null> | null
  /** The gamma each pair holds at no key */
  held: ReadonlyMap<string, bigint>
}

type Connection = { connector: IChainConnectorDot; networkId: string; metadataRpc: `0x${string}` }

const joinQueries = <A, B>(a: RpcQueryPack<A>, b: RpcQueryPack<B>): RpcQueryPack<[A, B]> => ({
  stateKeys: [...a.stateKeys, ...b.stateKeys],
  decodeResult: (values) => [
    a.decodeResult(values.slice(0, a.stateKeys.length)),
    b.decodeResult(values.slice(a.stateKeys.length)),
  ],
})

/** One value per pair of the double map `item(netuid, account)`, keyed by `gammaSlotId` */
const pairsQuery = <T>(
  metadataRpc: `0x${string}`,
  item: string,
  pairs: GammaPair[],
  decode: (value: unknown) => T,
  empty: T
): RpcQueryPack<ReadonlyMap<string, T>> => {
  const storage = parseMetadataRpcCached(metadataRpc).builder.buildStorage(PALLET, item)
  return {
    stateKeys: pairs.map(
      ({ netuid, account }) => storage.keys.enc(netuid, account) as `0x${string}`
    ),
    decodeResult: (values) =>
      new Map(
        pairs.map(({ netuid, account }, i) => {
          const raw = values[i]
          return [gammaSlotId(netuid, account), raw ? decode(storage.value.dec(raw)) : empty]
        })
      ),
  }
}

const FundedKeysSchema = z.array(z.string())

const warnOwnersUnread = (networkId: string, err: unknown) =>
  log.warn(`Failed to read gamma API key owners on ${networkId}: no deposit shows as lent`, { err })

/** The owners only decide the lent label, so an owner that does not decode never fails a balance. */
const ownersQuery = (
  networkId: string,
  metadataRpc: `0x${string}`,
  keys: string[]
): RpcQueryPack<GammaStorage["owners"]> => {
  const storage = parseMetadataRpcCached(metadataRpc).builder.buildStorage(PALLET, OWNER)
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

type Stage1 = Pick<GammaStorage, "fundedKeys" | "deposits" | "held">
type Stage2 = Pick<GammaStorage, "deposits" | "owners">

/** The funder index, the own-address deposit and the held gamma of every pair */
const stage1Query = ({ metadataRpc }: Connection, pairs: GammaPair[]): RpcQueryPack<Stage1> => {
  const query = joinQueries(
    joinQueries(
      pairsQuery(metadataRpc, COLDKEY_GAMMA_HOTKEYS, pairs, FundedKeysSchema.parse, []),
      pairsQuery(metadataRpc, GAMMA_DEPOSITS, pairs, toStoredGammaDeposit, null)
    ),
    pairsQuery(metadataRpc, GAMMA_BALANCES, pairs, z.bigint().parse, 0n)
  )
  return {
    ...query,
    decodeResult: (values) => {
      const [[fundedKeys, deposits], held] = query.decodeResult(values)
      return { fundedKeys, deposits, held }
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
    (fundedKeys.get(gammaSlotId(netuid, account)) ?? []).map((key) => ({ netuid, account: key }))
  )
  const query = joinQueries(
    pairsQuery(
      metadataRpc,
      GAMMA_DEPOSITS,
      funded.filter(({ netuid, account }) => !inStage1.has(gammaSlotId(netuid, account))),
      toStoredGammaDeposit,
      null
    ),
    ownersQuery(networkId, metadataRpc, uniq(funded.map(({ account }) => account)))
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
  ...stage1,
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
  const [stage2] = await fetchRpcQueryPack(
    connector,
    networkId,
    [stage2Query(connection, pairs, stage1.fundedKeys)],
    at
  )
  return joinStages(stage1, stage2)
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
    // Until stage 2 follows a changed index, it holds neither the new keys' deposits nor owners.
    filter(([stage1, stage2]) => isEqual(stage1.fundedKeys, stage2.fundedKeys)),
    map(([stage1, stage2]) => joinStages(stage1, stage2))
  )
}
