import {
  catchError,
  combineLatest,
  concat,
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  filter,
  from,
  interval,
  map,
  of,
  shareReplay,
  startWith,
  switchMap,
  tap,
  timer,
  withLatestFrom,
} from "rxjs"

import log from "../../log"
import { isEqualModuleResults } from "../../types/fingerprint"
import type { IBalanceModule } from "../../types/IBalanceModule"
import { getBalanceDefs } from "../shared"
import { stabilizeModuleResults } from "../shared/stabilizeBalances"
import { fetchBlockNumber, pinGammaBlock, watchSpecVersion } from "./block"
import { refills } from "./chain"
import type { MODULE_TYPE } from "./config"
import { toGammaFailure, toGammaPairs } from "./fetchBalances"
import { toGammaResults } from "./results"
import { watchGammaStorage } from "./storage"

const SUBSCRIPTION_INTERVAL = 30_000

/**
 * Storage is the trigger and the source of values: the chain pushes the funder index, the
 * deposits, the key owners and the held gamma of the request, then only their changes. Only a
 * capped deposit's spendable amount changes without a storage write, as the block number grows,
 * so the block number is fetched on each tick while a deposit refills, and never otherwise.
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

  return watchSpecVersion(connector, networkId).pipe(
    // An upgrade can change what storage means or the refill constants, so each spec pins again.
    switchMap(() => pinGammaBlock({ connector, networkId, miniMetadata })),
    switchMap((block) => {
      const storage$ = watchGammaStorage(block, pairs).pipe(
        shareReplay({ bufferSize: 1, refCount: true })
      )
      // A stale block number only under-reports a refilling spendable amount.
      let latest = block.now
      const now$ = interval(SUBSCRIPTION_INTERVAL).pipe(
        withLatestFrom(storage$),
        filter(([, { deposits }]) =>
          [...deposits.values()].some((deposit) => !!deposit && refills(deposit, latest))
        ),
        exhaustMap(() =>
          from(fetchBlockNumber(connector, networkId)).pipe(
            catchError((err) => {
              log.warn(`Failed to fetch the block number of ${networkId}`, { err })
              return EMPTY
            })
          )
        ),
        tap((now) => {
          latest = now
        }),
        startWith(latest)
      )
      return combineLatest([storage$, now$]).pipe(
        map(([storage, now]) => toGammaResults(balanceDefs, storage, now))
      )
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
