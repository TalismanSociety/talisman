import { phishingExceptionsStore } from "@core/domains/app/store.phishingExceptions"
import { bind } from "@react-rxjs/core"

import { debugObservable } from "./util/debugObservable"

export const [usePhishingExceptions] = bind(
  phishingExceptionsStore.observable.pipe(debugObservable("phishingExceptions$"))
)
