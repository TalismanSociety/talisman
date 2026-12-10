import type { SendEntry } from "@common/analytics/funds"
import type { TokenId } from "@talismn/chaindata-provider"

import type { ValidRequests } from "../../libs/requests/types"
import type { Address } from "../../types/base"
import type { PhishingSource } from "./protector/phishingSource"
import type { RemoteConfigData } from "./remote-config/fetchRemoteConfig"
import type { PhishingException } from "./store.phishingExceptions"

export type RemoteConfigStoreData = Omit<RemoteConfigData, "postHogUrl">

export interface QuickUnlockStoreData {
  /** Base64url-encoded WebAuthn credential ID */
  credentialId?: string
  /** Hashed password encrypted with PRF-derived AES-256-GCM key (Base64) */
  encryptedPassword?: string
  /** AES-GCM initialization vector (Base64) */
  iv?: string
  /** Salt passed to the WebAuthn PRF extension (Base64) */
  prfSalt?: string
}

export interface RequestOnboardCreatePassword {
  pass: string
  passConfirm: string
}

export interface RequestLogin {
  pass: string
}

export type AuthenticateResult = "unlocked" | "incorrect" | "keyring_mismatch" | "error"

export interface RequestRoute {
  route: string
}

export type SendFundsOpenRequest = {
  entry: SendEntry
  from?: Address
  tokenId?: TokenId
  tokenIds?: TokenId[]
  to?: Address
}

export type FeatureFlag = keyof RemoteConfigStoreData["featureFlags"]

type FALSE = "FALSE"
type TRUE = "TRUE"
type UNKNOWN = "UNKNOWN"

type StringTernary = FALSE | TRUE | UNKNOWN

export type LoggedinType = StringTernary

export type ChangePasswordRequest = {
  currentPw: string
  newPw: string
  newPwConfirm: string
}
export const ChangePasswordStatusUpdateStatus = {
  VALIDATING: "VALIDATING",
  PREPARING: "PREPARING",
  MNEMONICS: "MNEMONICS",
  KEYPAIRS: "KEYPAIRS",
  AUTH: "AUTH",
  DONE: "DONE",
  ERROR: "ERROR",
} as const

export type ChangePasswordStatusUpdateType =
  (typeof ChangePasswordStatusUpdateStatus)[keyof typeof ChangePasswordStatusUpdateStatus]

export type ChangePasswordStatusUpdate = {
  status: ChangePasswordStatusUpdateType
  message?: string
}

export interface CheckPasswordRequest {
  password: string
}

export interface RequestAllowPhishingSite {
  url: string
  source: PhishingSource
  remember: boolean
  exception: PhishingException
}

export interface RequestPhishingException {
  url: string
  source: PhishingSource
}

export interface QuickUnlockEnrollRequest {
  credentialId: string
  prfSalt: string
  /** Base64-encoded PRF output, used by the background to derive the encryption key */
  prfOutput: string
}

export interface QuickUnlockAuthenticateRequest {
  /** Base64-encoded PRF output, used by the background to derive the decryption key */
  prfOutput: string
}

/**
 * The outcome of a quick unlock attempt:
 * - `success` - the wallet is unlocked
 * - `failed` - the attempt didn't unlock the wallet, but the enrollment may still work later
 * - `unenrolled` - the enrollment can never unlock the wallet again and has been dropped, so the
 *   passkey is now useless and the UI may tell the authenticator about it
 */
export type QuickUnlockAuthenticateResult = "success" | "failed" | "unenrolled"

/** The non-sensitive part of the enrollment, needed by the UI to run the WebAuthn ceremony */
export interface QuickUnlockCredentialInfo {
  credentialId: string
  prfSalt: string
}

export interface AppMessages {
  "pri(app.onboardCreatePassword)": [RequestOnboardCreatePassword, boolean]
  "pri(app.authenticate)": [RequestLogin, AuthenticateResult]
  "pri(app.authStatus.subscribe)": [null, boolean, LoggedinType]
  "pri(app.lock)": [null, boolean]
  "pri(app.changePassword)": [ChangePasswordRequest, boolean]
  "pri(app.changePassword.subscribe)": [ChangePasswordRequest, boolean, ChangePasswordStatusUpdate]
  "pri(app.checkPassword)": [CheckPasswordRequest, boolean]
  "pri(app.dashboardOpen)": [RequestRoute, boolean]
  "pri(app.onboardOpen)": [null, boolean]
  "pri(app.popupOpen)": [string | undefined, boolean]
  "pri(app.sendFunds.open)": [SendFundsOpenRequest, boolean]
  "pri(app.promptLogin)": [null, boolean]
  "pri(app.phishing.addException)": [RequestAllowPhishingSite, boolean]
  "pri(app.phishing.getException)": [RequestPhishingException, PhishingException | null]
  "pri(app.phishing.removeException)": [PhishingException, boolean]
  "pri(app.phishing.removeAllExceptions)": [null, boolean]
  "pri(app.requests)": [null, boolean, ValidRequests[]]

  // quick unlock
  "pri(app.quickUnlock.enroll)": [QuickUnlockEnrollRequest, boolean]
  "pri(app.quickUnlock.unenroll)": [null, boolean]
  "pri(app.quickUnlock.isEnrolled.subscribe)": [null, boolean, { enrolled: boolean }]
  "pri(app.quickUnlock.getCredentialInfo)": [null, QuickUnlockCredentialInfo | null]
  "pri(app.quickUnlock.authenticate)": [
    QuickUnlockAuthenticateRequest,
    QuickUnlockAuthenticateResult,
  ]
}
