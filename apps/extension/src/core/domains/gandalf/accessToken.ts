import {
  anchorClocks,
  type ClockAnchor,
  elapsedSince,
  GANDALF_TOKEN_EXPIRY_BUFFER_MS,
} from "@common/gandalfTokenClock"
import { log } from "@common/log"
import { getErrorMessage } from "@talismn/util"

import { GandalfRequestError, requestAccessToken, type TokenRejection } from "./client"
import { ensureRegistered, type GandalfCredentials, replaceLostRegistration } from "./registration"

const MIN_BACKOFF_MS = 30_000
const MAX_BACKOFF_MS = 10 * 60_000
const EXP_ROUNDED_DOWN_TO_SECOND_MS = 1_000

type TokenState =
  | { kind: "none" }
  | { kind: "acquiring"; acquisition: Promise<string> }
  | { kind: "token"; accessToken: string; requestedAt: ClockAnchor; ttlMs: number }
  | { kind: "backoff"; failedAt: ClockAnchor; waitMs: number; error: Error }

let state: TokenState = { kind: "none" }
let serverClockOffsetMs = 0

const isFresh = (requestedAt: ClockAnchor, ttlMs: number) =>
  elapsedSince(requestedAt) < ttlMs - GANDALF_TOKEN_EXPIRY_BUFFER_MS - EXP_ROUNDED_DOWN_TO_SECOND_MS

/**
 * Resolves to a Gandalf access token that stays valid for at least
 * `GANDALF_TOKEN_EXPIRY_BUFFER_MS` after this call.
 *
 * Serves the cached token while it is fresh, rejects without a request while a failed
 * acquisition is in its backoff window, and otherwise joins or starts the single in-flight
 * acquisition, which no caller can abort.
 */
export const getAccessToken = (): Promise<string> => {
  if (state.kind === "acquiring") return state.acquisition
  if (state.kind === "token" && isFresh(state.requestedAt, state.ttlMs))
    return Promise.resolve(state.accessToken)
  if (state.kind === "backoff" && elapsedSince(state.failedAt) < state.waitMs)
    return Promise.reject(state.error)
  const acquisition = acquire()
  state = { kind: "acquiring", acquisition }
  return acquisition
}

const acquire = async (): Promise<string> => {
  try {
    return await mintRecovering(await ensureRegistered())
  } catch (cause) {
    const error =
      cause instanceof Error
        ? cause
        : new Error(getErrorMessage(cause, "Failed to obtain access token"))
    log.error("Gandalf: failed to obtain access token", error)
    state = { kind: "backoff", failedAt: anchorClocks(), waitMs: backoffMs(error), error }
    throw error
  }
}

const mintRecovering = async (initialCredentials: GandalfCredentials): Promise<string> => {
  let credentials = initialCredentials
  const recovered = new Set<TokenRejection["code"]>()
  for (;;) {
    try {
      return await mint(credentials)
    } catch (error) {
      const rejection = error instanceof GandalfRequestError ? error.rejection : undefined
      if (!rejection || recovered.has(rejection.code)) throw error
      recovered.add(rejection.code)
      credentials = await recover(rejection, credentials)
    }
  }
}

const mint = async ({ installId, privateKeyHex }: GandalfCredentials): Promise<string> => {
  const requestedAt = anchorClocks()
  const { accessToken, expiresIn } = await requestAccessToken(
    installId,
    privateKeyHex,
    requestedAt.wall + serverClockOffsetMs
  )
  const ttlMs = expiresIn * 1000
  if (!isFresh(requestedAt, ttlMs)) throw new Error("Gandalf access token was stale on arrival")
  state = { kind: "token", accessToken, requestedAt, ttlMs }
  return accessToken
}

const recover = async (
  rejection: TokenRejection,
  credentials: GandalfCredentials
): Promise<GandalfCredentials> => {
  switch (rejection.code) {
    case "install_not_found":
      return replaceLostRegistration(credentials.installId)
    case "timestamp_out_of_range":
      serverClockOffsetMs = rejection.serverTimeMs - Date.now()
      log.warn("Gandalf: signing with the server's clock, offset (ms)", serverClockOffsetMs)
      return credentials
  }
}

const backoffMs = (error: Error) => {
  const retryAfterMs = error instanceof GandalfRequestError ? (error.retryAfter ?? 0) * 1000 : 0
  return Math.min(MAX_BACKOFF_MS, Math.max(MIN_BACKOFF_MS, retryAfterMs))
}
