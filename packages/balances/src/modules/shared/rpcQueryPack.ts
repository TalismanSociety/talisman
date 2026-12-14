import type { IChainConnectorDot } from "@talismn/chain-connectors"
import type { DotNetworkId } from "@talismn/chaindata-provider"
import { type ChunkedOptions, isNotNil, mapWithYield, switchMapChunked } from "@talismn/util"
import { Observable, of } from "rxjs"

import log from "../../log"
import type { QueryStorageResult } from "./types"

export type MaybeStateKey = `0x${string}` | null

export type RpcQueryPack<T> = {
  stateKeys: MaybeStateKey[]
  decodeResult: (changes: MaybeStateKey[]) => T
}

type QueryStorageResultContent = QueryStorageResult[0]

type ChangesByKey = ReadonlyMap<`0x${string}`, `0x${string}`>

/** Result types of a pack of queries, position by position — a mixed-type pack stays typed */
type RpcQueryPackResults<Q extends readonly RpcQueryPack<unknown>[]> = {
  [K in keyof Q]: Q[K] extends RpcQueryPack<infer T> ? T : never
}

export const fetchRpcQueryPack = async <Q extends readonly RpcQueryPack<unknown>[]>(
  connector: IChainConnectorDot,
  networkId: DotNetworkId,
  queries: readonly [...Q],
  /** block to read from — pass it to keep a multi-call poll on one block */
  at?: `0x${string}`
): Promise<RpcQueryPackResults<Q>> => {
  const allStateKeys = queries.flatMap(({ stateKeys }) => stateKeys).filter(isNotNil)

  // doing a query without keys would throw an error => return early
  if (!allStateKeys.length)
    return queries.map(({ stateKeys, decodeResult }) =>
      decodeResult(stateKeys.map(() => null))
    ) as RpcQueryPackResults<Q>

  const [result] = await connector.send<QueryStorageResult>(
    networkId,
    "state_queryStorageAt",
    at ? [allStateKeys, at] : [allStateKeys]
  )

  // a valid state_queryStorageAt response carries one entry per queried block — an empty
  // response is a bad response, not absent values: decoding it would fabricate "no value"
  // for every queried key (eg empty Lock reads deleting lock-only balances)
  if (!result) throw new Error(`Empty state_queryStorageAt response on ${networkId}`)

  return decodeRpcQueryPackChunked(queries, new Map(result.changes), {
    label: `rpcQueryPack decode ${networkId}`,
  }) as Promise<RpcQueryPackResults<Q>>
}

/**
 * The connector reports a chain that has been unreachable for a while with a StaleRpcError,
 * but keeps the subscription registered and re-issues it when a socket reconnects (the
 * first notification after that is a full snapshot again). Matched by its `type` rather
 * than `instanceof`, so a second copy of @talismn/chain-connectors still matches.
 */
export const isStaleRpcError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { type?: unknown }).type === "STALE_RPC_ERROR"

/**
 * Wraps the raw state_subscribeStorage subscription and emits, for every storage change
 * callback, a SNAPSHOT of the accumulated changes keyed by state key.
 *
 * A snapshot (shallow copy of string refs, cheap) is required because decoding is chunked
 * and asynchronous: a later websocket callback must not mutate the map that an in-flight
 * decode is reading.
 *
 * A StaleRpcError does not end the stream. Erroring would unsubscribe, and with no
 * subscription holding the chain's socket, every later request (eg the dtao poll) would
 * open and close a socket of its own, starting from the network's first RPC each time.
 */
const getRawStorageUpdates$ = (
  connector: IChainConnectorDot,
  networkId: DotNetworkId,
  allStateKeys: `0x${string}`[],
  timeout: number | false
): Observable<ChangesByKey> =>
  new Observable<ChangesByKey>((subscriber) => {
    // first subscription callback includes results for all state keys, but further callbacks will only include the ones that changed
    // => we need to keep all results in memory and update them after each callback, so we can emit the full result set each time
    const changesCache = new Map<`0x${string}`, `0x${string}`>()

    const promUnsub = connector.subscribe(
      networkId,
      "state_subscribeStorage",
      "state_storage",
      [allStateKeys],
      (error, result: QueryStorageResultContent) => {
        if (error) {
          if (isStaleRpcError(error)) log.warn(`Storage subscription stale on ${networkId}`)
          else subscriber.error(error)
        } else if (result) {
          // update the cache
          for (const [stateKey, encodedResult] of result.changes)
            changesCache.set(stateKey, encodedResult)

          subscriber.next(new Map(changesCache))
        }
      },
      timeout
    )

    promUnsub.catch((error) => subscriber.error(error))
    return () => {
      promUnsub.then(
        (unsub) => unsub("state_unsubscribeStorage"),
        () => {}
      )
    }
  })

export const getRpcQueryPack$ = <T>(
  connector: IChainConnectorDot,
  networkId: DotNetworkId,
  queries: RpcQueryPack<T>[],
  timeout: number | false = false
): Observable<T[]> => {
  const allStateKeys = queries.flatMap(({ stateKeys }) => stateKeys).filter(isNotNil)

  // doing a query without keys would throw an error => return early
  if (!allStateKeys.length)
    return of(queries.map(({ stateKeys, decodeResult }) => decodeResult(stateKeys.map(() => null))))

  // decode and emit results for all queries, chunked with latest-wins semantics: the
  // per-query SCALE decode yields the thread on budget, and when a new block's changes
  // arrive mid-decode the in-flight decode is aborted (the new snapshot contains the
  // aborted block's changes too, so nothing is lost — emissions coalesce under load)
  return getRawStorageUpdates$(connector, networkId, allStateKeys, timeout).pipe(
    switchMapChunked(
      (changesByKey, { slicer }) => decodeRpcQueryPackChunked(queries, changesByKey, { slicer }),
      { label: `decode ${networkId}` }
    )
  )
}

const decodeRpcQueryPackChunked = <T>(
  queries: readonly RpcQueryPack<T>[],
  changesByKey: ChangesByKey,
  options?: ChunkedOptions
): Promise<T[]> =>
  mapWithYield(
    queries,
    ({ stateKeys, decodeResult }) =>
      decodeResult(stateKeys.map((stateKey) => (stateKey && changesByKey.get(stateKey)) ?? null)),
    options
  )
