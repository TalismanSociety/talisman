import { isNotNil, reportJsActivity } from "@talismn/util"
import {
  catchError,
  concat,
  defer,
  distinctUntilChanged,
  filter,
  interval,
  map,
  merge,
  Observable,
  type OperatorFunction,
  of,
  switchMap,
  tap,
  timer,
} from "rxjs"

import log from "../../log"
import { isEqualModuleResults } from "../../types/fingerprint"
import type { IBalanceModule } from "../../types/IBalanceModule"
import { getBalanceDefs } from "../shared"
import { stabilizeModuleResults } from "../shared/stabilizeBalances"
import { MODULE_TYPE } from "./config"
import { pinGammaBlock, readGammaBalances, toGammaFailure, toGammaPairs } from "./fetchBalances"
import {
  failGammaPlan,
  mergeGammaReads,
  NO_GAMMA_READS,
  planGammaReads,
  toGammaResults,
} from "./reads"
import { type GammaStorage, watchGammaStorage } from "./storage"

const SUBSCRIPTION_INTERVAL = 30_000

/**
 * Runs one read at a time. The triggers that arrive during a read collapse into one read after it,
 * which refreshes if any of them asked to. Unsubscribing aborts the read in progress.
 */
const readOneAtATime =
  <T>(read: (refresh: boolean, signal: AbortSignal) => Promise<T>): OperatorFunction<boolean, T> =>
  (refreshes$) =>
    new Observable<T>((subscriber) => {
      const abort = new AbortController()
      let reading = false
      let next: { refresh: boolean } | null = null

      const start = (refresh: boolean) => {
        if (abort.signal.aborted) return
        reading = true
        read(refresh, abort.signal).then(
          (result) => {
            subscriber.next(result)
            reading = false
            const follow = next
            next = null
            if (follow) start(follow.refresh)
          },
          (err) => subscriber.error(err)
        )
      }

      const subscription = refreshes$.subscribe({
        next: (refresh) => {
          if (!reading) start(refresh)
          else next = { refresh: refresh || !!next?.refresh }
        },
        error: (err) => subscriber.error(err),
      })
      return () => {
        abort.abort()
        subscription.unsubscribe()
      }
    })

/**
 * Storage is the trigger and the runtime API is the source of values. The chain pushes the
 * funder index, the deposits and the key owners of the request, then only their changes. A
 * runtime call runs only for an account whose storage differs from what its last call was read
 * for. The timer only refreshes what storage cannot show: a failed read and a capped deposit.
 */
export const subscribeBalances: IBalanceModule<typeof MODULE_TYPE>["subscribeBalances"] = ({
  networkId,
  tokensWithAddresses,
  connector,
  miniMetadata,
}) => {
  if (!tokensWithAddresses.length) return of({ success: [], errors: [] })

  const balanceDefs = getBalanceDefs<typeof MODULE_TYPE>(tokensWithAddresses)
  const pairs = toGammaPairs(balanceDefs)
  const request = { connector, networkId, miniMetadata }

  return defer(() => pinGammaBlock(request)).pipe(
    switchMap((block) => {
      let storage: GammaStorage | undefined
      let reads = NO_GAMMA_READS
      /** the owners of the last read, for a chain whose storage does not list the funded keys */
      let polledOwners: GammaStorage["owners"] = null

      const read = async (refresh: boolean, signal: AbortSignal) => {
        const pushed = storage
        if (!pushed) return null

        const plan = planGammaReads(pairs, pushed, reads, refresh)
        reads = mergeGammaReads(reads, plan.settled)
        const accounts = new Set([...plan.funded, ...plan.borrowed].map(({ account }) => account))
        if (accounts.size)
          try {
            const fresh = await readGammaBalances(
              request,
              pairs.filter(({ account }) => accounts.has(account)),
              reads,
              refresh,
              signal
            )
            reads = fresh.reads
            polledOwners = fresh.owners
          } catch (err) {
            if (signal.aborted) return null
            log.warn(`Failed to read ${MODULE_TYPE} on ${networkId}`, { err })
            reads = mergeGammaReads(
              reads,
              failGammaPlan(plan, err instanceof Error ? err : new Error(String(err)))
            )
          }

        const results = toGammaResults(
          networkId,
          balanceDefs,
          reads,
          pushed.fundedKeys ? pushed.owners : polledOwners
        )
        reportJsActivity(`read ${MODULE_TYPE} ${networkId} (${results.success.length})`)
        return results
      }

      return merge(
        watchGammaStorage(block, pairs).pipe(
          tap((pushed) => {
            storage = pushed
          }),
          map(() => false)
        ),
        interval(SUBSCRIPTION_INTERVAL).pipe(map(() => true))
      ).pipe(readOneAtATime(read), filter(isNotNil))
    }),
    catchError((err, retried) =>
      concat(
        of(toGammaFailure(networkId, balanceDefs, err)),
        timer(SUBSCRIPTION_INTERVAL).pipe(switchMap(() => retried))
      )
    ),
    stabilizeModuleResults(),
    distinctUntilChanged(isEqualModuleResults)
  )
}
