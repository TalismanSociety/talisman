import { TALISMAN_WEB_APP_DOMAIN } from "@common/constants"
import { log } from "@common/log"
import type { Subscription } from "rxjs"

import { getBlobStore } from "../../../db/blobs"
import { sessionStorage } from "../../../util/sessionStorageCompat"
import { getHostName } from "../helpers"
import {
  EMPTY_PHISHING_EXCEPTIONS,
  isSameException,
  type PhishingException,
  type PhishingExceptions,
  phishingExceptionsStore,
  toPhishingExceptions,
  withException,
  withoutAllOf,
  withoutException,
} from "../store.phishingExceptions"
import { initialPhishingList } from "./initial-phishing-list"
import { createPhishingDetector, type MetaMaskPhishingList } from "./phishingDetector"
import type { PhishingSource } from "./phishingSource"

// Supports ETag-based conditional requests (304 = no re-download).
const METAMASK_CONFIG_URL = "https://phishing-detection.api.cx.metamask.io/v1/stalelist"
const POLKADOT_CONFIG_URL = "https://polkadot.js.org/phishing/all.json"

const REFRESH_INTERVAL_MIN = 5
const REFRESH_TIMEOUT_MS = 15_000
const INITIAL_REFRESH_DELAY_MS = 30_000

const DEFAULT_ALLOW: ReadonlyArray<string> = [
  TALISMAN_WEB_APP_DOMAIN, // app.talisman.xyz
  TALISMAN_WEB_APP_DOMAIN.split(".").slice(1).join("."), // talisman.xyz
]

type HostList = { allow: string[]; deny: string[] }

/** API envelope: the actual list is nested under `data`. */
type MetaMaskApiResponse = { data: MetaMaskPhishingList }

/** Shape stored in the blob store: data + ETag for conditional fetching. */
type PhishingBlob<T> = { etag: string; data: T }

const metamaskBlobStore = getBlobStore<PhishingBlob<MetaMaskPhishingList>>("phishing-metamask")
const polkadotBlobStore = getBlobStore<PhishingBlob<HostList>>("phishing-polkadot")

// ─── Validators ─────────────────────────────────────────────────────────────

function isValidMetamaskList(data: unknown): data is MetaMaskPhishingList {
  if (!data || typeof data !== "object") return false
  const obj = data as Record<string, unknown>
  return (
    Array.isArray(obj.blocklist) &&
    obj.blocklist.length > 0 &&
    Array.isArray(obj.blocklistPaths) &&
    obj.blocklistPaths.every((path) => typeof path === "string") &&
    Array.isArray(obj.fuzzylist) &&
    Array.isArray(obj.allowlist) &&
    typeof obj.tolerance === "number" &&
    typeof obj.version === "number"
  )
}

/** Unwrap the API envelope, returning the inner list or null. */
function extractMetamaskList(raw: unknown): MetaMaskPhishingList | null {
  const envelope = raw as MetaMaskApiResponse
  return isValidMetamaskList(envelope?.data) ? envelope.data : null
}

function normaliseUrlException(url: string): string | null {
  try {
    const parsed = new URL(url)
    parsed.hash = ""
    parsed.search = ""
    parsed.username = ""
    parsed.password = ""
    parsed.hostname = parsed.hostname.toLowerCase()
    return parsed.toString()
  } catch {
    return null
  }
}

function isPathMatch(match: unknown): match is string {
  return typeof match === "string" && match.includes("/")
}

function isValidPolkadotList(data: unknown): data is HostList {
  if (!data || typeof data !== "object") return false
  const obj = data as Record<string, unknown>
  return Array.isArray(obj.deny) && obj.deny.length > 0 && Array.isArray(obj.allow)
}

const normaliseHost = (host: string) => host.toLowerCase().replace(/\.$/, "")

const toDenySet = (deny: string[]) => new Set(deny.map(normaliseHost))

/**
 * Matches a host against a deny list: an entry matches if it is the host or one of its parent
 * domains. Replicates `checkHost` from `@polkadot/phishing` (minus tldts normalization — hosts
 * passed in are already URL-parsed hostnames).
 */
const checkHost = (deny: Set<string>, host: string): boolean => {
  const labels = normaliseHost(host).split(".")
  return labels.some((_, i) => deny.has(labels.slice(i).join(".")))
}

// ─── Module state ───────────────────────────────────────────────────────────

let metamaskDetector = createPhishingDetector(initialPhishingList)
let polkadotDeny = new Set<string>()
let sessionExceptions = EMPTY_PHISHING_EXCEPTIONS
let savedExceptions = EMPTY_PHISHING_EXCEPTIONS
let savedExceptionsSubscription: Subscription | null = null
const etags = { polkadot: "", metamask: "" }

/** Controller for in-flight fetch requests; aborted on dispose or new refresh cycle. */
let fetchController: AbortController | null = null

// ─── Data fetching ──────────────────────────────────────────────────────────

/**
 * Fetch a URL with ETag-based conditional caching.
 * Returns parsed JSON + new ETag when data changed, or null on 304 Not Modified.
 * Throws on network/HTTP errors so callers can keep existing data.
 */
async function fetchWithEtag(
  url: string,
  currentEtag: string,
  signal?: AbortSignal
): Promise<{ data: unknown; etag: string } | null> {
  const headers: HeadersInit = {}
  if (currentEtag) headers["If-None-Match"] = currentEtag

  const response = await fetch(url, { headers, signal })
  if (response.status === 304) return null
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`)

  const data: unknown = await response.json()
  const etag = response.headers.get("etag") ?? ""
  return { data, etag }
}

async function refreshMetamaskList(signal?: AbortSignal) {
  try {
    const result = await fetchWithEtag(METAMASK_CONFIG_URL, etags.metamask, signal)
    if (signal?.aborted || !result) return

    const list = extractMetamaskList(result.data)
    if (!list) {
      throw new Error("Invalid MetaMask phishing list structure")
    }

    metamaskDetector = createPhishingDetector(list)
    etags.metamask = result.etag
    metamaskBlobStore.set({ etag: result.etag, data: list })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return
    log.error("Error refreshing MetaMask phishing list", { error })
  }
}

async function refreshPolkadotList(signal?: AbortSignal) {
  try {
    const result = await fetchWithEtag(POLKADOT_CONFIG_URL, etags.polkadot, signal)
    if (signal?.aborted || !result) return

    if (!isValidPolkadotList(result.data)) {
      throw new Error("Invalid Polkadot phishing list structure")
    }

    polkadotDeny = toDenySet(result.data.deny)
    etags.polkadot = result.etag
    polkadotBlobStore.set({ etag: result.etag, data: result.data })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return
    log.error("Error refreshing Polkadot phishing list", { error })
  }
}

// ─── Initialisation ─────────────────────────────────────────────────────────

/** Lazy-init: DB restore + periodic refresh are started on first use, not at import time. */
let initialised: Promise<void> | null = null
let lifecycleGeneration = 0

function ensureInitialised(): Promise<void> {
  if (!initialised) {
    const generation = lifecycleGeneration
    savedExceptionsSubscription = phishingExceptionsStore.observable.subscribe((exceptions) => {
      savedExceptions = exceptions
    })
    const promise = restorePersistedState().then(async ({ hasMetamaskCache }) => {
      if (generation !== lifecycleGeneration || initialised !== promise) return
      if (!hasMetamaskCache) await refreshPhishingLists()
      if (generation !== lifecycleGeneration || initialised !== promise) return
      // start periodic refresh 30 s after first use
      refreshTimer = setTimeout(() => scheduleRefresh(generation), INITIAL_REFRESH_DELAY_MS)
    })
    initialised = promise
  }
  return initialised
}

/** Restore cached phishing data and user exceptions. Dexie auto-opens the DB on first query. */
async function restorePersistedState(): Promise<{ hasMetamaskCache: boolean }> {
  let hasMetamaskCache = false

  try {
    const [mmBlob, pdBlob, session, saved] = await Promise.all([
      metamaskBlobStore.get(),
      polkadotBlobStore.get(),
      sessionStorage.get("phishingExceptions"),
      phishingExceptionsStore.get().catch(() => EMPTY_PHISHING_EXCEPTIONS),
    ])

    sessionExceptions = toPhishingExceptions(session)
    savedExceptions = saved

    if (mmBlob && isValidMetamaskList(mmBlob.data)) {
      metamaskDetector = createPhishingDetector(mmBlob.data)
      etags.metamask = mmBlob.etag
      hasMetamaskCache = true
    }
    if (pdBlob && isValidPolkadotList(pdBlob.data)) {
      polkadotDeny = toDenySet(pdBlob.data.deny)
      etags.polkadot = pdBlob.etag
    }
  } catch (err) {
    log.error("Error restoring phishing data", { err })
  }

  return { hasMetamaskCache }
}

// Periodic refresh: recursive setTimeout naturally prevents overlapping fetches.
let refreshTimer: ReturnType<typeof setTimeout> | null = null

async function scheduleRefresh(generation = lifecycleGeneration) {
  await refreshPhishingLists()
  if (generation !== lifecycleGeneration || !initialised) return
  refreshTimer = setTimeout(() => scheduleRefresh(generation), REFRESH_INTERVAL_MIN * 60 * 1000)
}

// ─── Public API ─────────────────────────────────────────────────────────────

/** Force-refresh both phishing lists. Exposed for manual triggers and testing. */
export async function refreshPhishingLists(): Promise<void> {
  // Abort any in-flight fetches from a previous refresh cycle
  fetchController?.abort()
  const controller = new AbortController()
  fetchController = controller
  let didTimeout = false
  const timeout = setTimeout(() => {
    didTimeout = true
    controller.abort()
  }, REFRESH_TIMEOUT_MS)

  try {
    await Promise.all([
      refreshMetamaskList(controller.signal),
      refreshPolkadotList(controller.signal),
    ])
    if (didTimeout) log.warn("Timed out refreshing phishing lists")
  } finally {
    clearTimeout(timeout)
    if (fetchController === controller) fetchController = null
  }
}

/** Check whether a URL is on a known phishing list. Lazily initialises on first call. */
export async function isPhishingSite(url: string): Promise<boolean> {
  await ensureInitialised()

  const { val: host, ok } = getHostName(url)
  if (!ok) return false

  if (isAllowedHost(host)) return false

  // polkadot deny list
  if (checkHost(polkadotDeny, host)) {
    log.warn(`Phishing site listed on Polkadot list: ${host}`)
    return true
  }

  // metamask deny / fuzzy list
  const { match, result: mmResult } = metamaskDetector(url)
  if (mmResult) {
    const urlException = normaliseUrlException(url)
    if (urlException && isPathMatch(match) && isAllowedUrl(urlException)) return false

    log.warn(`Phishing site listed on MetaMask list: ${host}`)
    return true
  }

  return false
}

const userExceptions = () => [sessionExceptions, savedExceptions]

const isAllowedHost = (host: string) =>
  DEFAULT_ALLOW.includes(host) || userExceptions().some(({ hosts }) => hosts.includes(host))

const isAllowedUrl = (url: string) => userExceptions().some(({ urls }) => urls.includes(url))

export function isExemptHost(host: string): boolean {
  return (
    isAllowedHost(host) ||
    userExceptions().some(({ urls }) => urls.some((url) => new URL(url).hostname === host))
  )
}

/**
 * The narrowest exception that stops this warning: the URL itself when only a path is listed.
 * None when the lists no longer flag a URL they warned about, so a delisted page never widens to its host.
 */
function toException(url: string, source: PhishingSource): PhishingException | null {
  const { val: host, ok } = getHostName(url)
  if (!ok || !host) return null

  if (checkHost(polkadotDeny, host)) return { host }
  const { match, result: mmResult } = metamaskDetector(url)
  if (!mmResult) return source === "blockaid" ? { host } : null
  if (!isPathMatch(match)) return { host }

  const urlException = normaliseUrlException(url)
  return urlException ? { url: urlException } : null
}

// session storage outlives service worker suspension, but not a browser or extension restart
async function setSessionExceptions(exceptions: PhishingExceptions) {
  await sessionStorage.set({ phishingExceptions: exceptions })
  sessionExceptions = exceptions
}

/** The exception that "I trust this site" would add for this URL. */
export async function getException(
  url: string,
  source: PhishingSource
): Promise<PhishingException | null> {
  await ensureInitialised()
  return toException(url, source)
}

let exceptionWrites: Promise<unknown> = Promise.resolve()

/** Run exception writes one at a time, so each reads both storage areas as the previous one left them. */
function inTurn<T>(write: () => Promise<T>): Promise<T> {
  const result = exceptionWrites.then(write)
  exceptionWrites = result.catch(() => undefined)
  return result
}

/**
 * Allow a URL until the browser restarts, or until the user removes it when `remember` is set.
 * Refuses when the lists changed since the user saw `confirmed`, so a trust never covers more than they agreed to.
 */
export function addException(
  url: string,
  source: PhishingSource,
  remember: boolean,
  confirmed: PhishingException
): Promise<boolean> {
  return inTurn(async () => {
    await ensureInitialised()

    const exception = toException(url, source)
    if (!exception || !isSameException(exception, confirmed)) return false

    if (remember)
      savedExceptions = await phishingExceptionsStore.mutate((saved) =>
        withException(saved, exception)
      )
    else await setSessionExceptions(withException(sessionExceptions, exception))
    return true
  })
}

/** Forget an exception, remembered or not, so the site is flagged again. */
export function removeException(exception: PhishingException): Promise<void> {
  return inTurn(async () => {
    await ensureInitialised()

    await setSessionExceptions(withoutException(sessionExceptions, exception))
    savedExceptions = await phishingExceptionsStore.mutate((saved) =>
      withoutException(saved, exception)
    )
  })
}

/** Forget every remembered exception, so each of those sites is flagged again. */
export function removeAllExceptions(): Promise<void> {
  return inTurn(async () => {
    await ensureInitialised()

    const remembered = await phishingExceptionsStore.get()
    await setSessionExceptions(withoutAllOf(sessionExceptions, remembered))
    savedExceptions = await phishingExceptionsStore.mutate((saved) =>
      withoutAllOf(saved, remembered)
    )
  })
}

/** Tear down timers and abort in-flight fetches. Useful for clean shutdown and testing. */
export function dispose(): void {
  lifecycleGeneration++
  fetchController?.abort()
  fetchController = null
  if (refreshTimer) {
    clearTimeout(refreshTimer)
    refreshTimer = null
  }
  metamaskDetector = createPhishingDetector(initialPhishingList)
  polkadotDeny = new Set()
  etags.metamask = ""
  etags.polkadot = ""
  savedExceptionsSubscription?.unsubscribe()
  savedExceptionsSubscription = null
  sessionExceptions = EMPTY_PHISHING_EXCEPTIONS
  savedExceptions = EMPTY_PHISHING_EXCEPTIONS
  initialised = null
}
