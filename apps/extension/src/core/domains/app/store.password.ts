import type { KeyringStorage } from "@talismn/keyring"
import { assert } from "@talismn/util"
import { compare, genSalt, hash } from "bcryptjs"
import { BehaviorSubject, Subject } from "rxjs"
import { Err, Ok, type Result } from "ts-results"

import { StorageProvider } from "../../libs/Store"
import { createNotification } from "../../notifications"
import { sessionStorage } from "../../util/sessionStorageCompat"
import { DEFAULT_AUTO_LOCK_MINUTES, isUsableAutoLockDuration } from "./autoLock"
import type { PasswordCheck } from "./walletPassword"

/* ----------------------------------------------------------------
Contains sensitive data.
Should not be used outside of the Extension handler.
------------------------------------------------------------------*/

type LOGGEDIN_TRUE = "TRUE"
type LOGGEDIN_FALSE = "FALSE"
type LOGGEDIN_UNKNOWN = "UNKNOWN"
const TRUE: LOGGEDIN_TRUE = "TRUE"
const FALSE: LOGGEDIN_FALSE = "FALSE"
const UNKNOWN: LOGGEDIN_UNKNOWN = "UNKNOWN"

export type LoggedInType = LOGGEDIN_TRUE | LOGGEDIN_FALSE | LOGGEDIN_UNKNOWN

export type PasswordStoreData = {
  salt?: string
  isTrimmed: boolean
  isHashed: boolean
  /** unlock record of earlier versions: the first unlock after the update moves it into the keyring */
  secret?: string
  check?: string
}

type PasswordSettings = Pick<PasswordStoreData, "isTrimmed" | "isHashed" | "salt">

const initialData = {
  // passwords from early versions of Talisman were 'trimmed'.
  isTrimmed: true,
  isHashed: false,
  salt: undefined,
}

const ALARM_NAME = "talisman-autolock-alarm"

export type LockReason = "manual" | "auto_lock" | "error"
export type UnlockMethod = { method: "password" | "quick_unlock"; passwordCheck: PasswordCheck }
export type SessionStart = UnlockMethod | "onboarding" | "password_change"

export type LockFact =
  | { type: "unlocked"; how: UnlockMethod }
  | { type: "locked"; reason: LockReason }

export class PasswordStore extends StorageProvider<PasswordStoreData> {
  isLoggedIn = new BehaviorSubject<LoggedInType>(UNKNOWN)
  readonly lockFacts$ = new Subject<LockFact>()

  constructor(prefix: string, data: Partial<PasswordStoreData> = initialData) {
    super(prefix, data)
    // on every instantiation of this store, check to see if logged in
    this.hasPassword().then((result) => this.isLoggedIn.next(result ? TRUE : FALSE))

    chrome.alarms.onAlarm.addListener(async (alarm) => {
      if (alarm.name !== ALARM_NAME) return
      if (this.isLoggedIn.value !== TRUE) return

      await this.clearPassword("auto_lock")
      createNotification("autolocked", "", "autolocked")
    })
  }

  public async resetAutolockTimer(
    minutes?: number,
    { preserveExisting = false }: { preserveExisting?: boolean } = {}
  ) {
    // Don't modify the alarm while login status is still being determined.
    // This prevents clearing a valid alarm from a previous session during startup,
    // when the settings subscription fires before hasPassword() has resolved.
    if (this.isLoggedIn.value === UNKNOWN) return

    // When logged out, clear any existing alarm and stop.
    if (this.isLoggedIn.value !== TRUE) {
      await chrome.alarms.clear(ALARM_NAME)
      return
    }

    // minutes === undefined means settings haven't loaded yet — preserve any existing alarm.
    if (minutes === undefined) return

    // Only 0 disables auto-lock. Any other unusable value is a corrupted setting, and must
    // fall back to the default rather than schedule an alarm that never fires.
    const delayInMinutes = isUsableAutoLockDuration(minutes) ? minutes : DEFAULT_AUTO_LOCK_MINUTES

    if (delayInMinutes === 0) {
      await chrome.alarms.clear(ALARM_NAME)
      return
    }

    // When preserveExisting is set (startup/settings-sync), keep an alarm that
    // would fire sooner than the new one. This prevents service worker restarts
    // from extending the unlock window.
    if (preserveExisting) {
      const existing = await chrome.alarms.get(ALARM_NAME)
      if (existing && existing.scheduledTime <= Date.now() + delayInMinutes * 60_000) return
    }

    // Replace the existing alarm with a fresh one-shot alarm.
    await chrome.alarms.clear(ALARM_NAME)
    await chrome.alarms.create(ALARM_NAME, { delayInMinutes })
  }

  /**
   * Hashes a new password with a new salt. Saves nothing: the caller saves both with the keyring.
   */
  async createPassword(plaintextPw: string) {
    const salt = await generateSalt()
    const pwResult = await getHashedPassword(plaintextPw, salt)
    if (!pwResult.ok) pwResult.unwrap()

    return { password: pwResult.val, salt }
  }

  /**
   * Applies `settings` and drops the unlock record of earlier versions, in the same storage write
   * as the keyring's items.
   */
  saveWithKeyring(settings: Partial<PasswordSettings>, keyringItems: { keyring: KeyringStorage }) {
    return this.mutateAlongside(
      ({ secret: _secret, check: _check, ...current }) => ({ ...current, ...settings }),
      keyringItems
    )
  }

  async setPassword(password: string, start: SessionStart) {
    const wasLoggedIn = await this.#writeSession(password)
    if (!wasLoggedIn && typeof start === "object")
      this.lockFacts$.next({ type: "unlocked", how: start })
  }

  async #writeSession(password: string | undefined) {
    // the session mutation must complete before the login status changes, or the transformed
    // password would still be retrievable while the wallet reports itself as locked
    if (typeof password === "string") await sessionStorage.set({ password })
    else await sessionStorage.remove("password")

    const wasLoggedIn = this.isLoggedIn.value === TRUE
    this.isLoggedIn.next(password !== undefined ? TRUE : FALSE)
    return wasLoggedIn
  }

  public async getHashedPassword(plaintextPw: string) {
    const salt = await this.get("salt")
    assert(salt, "Password salt has not been generated yet")

    const { err, val } = await getHashedPassword(plaintextPw, salt)
    if (err) throw new Error(val)

    return val
  }

  public async clearPassword(reason: LockReason) {
    const wasLoggedIn = await this.#writeSession(undefined)
    if (wasLoggedIn) this.lockFacts$.next({ type: "locked", reason })

    // clear autolock timer
    await this.resetAutolockTimer()
  }

  async transformPassword(password: string) {
    let result = password
    const { isTrimmed, isHashed, salt } = await this.get()
    if (isTrimmed) result = result.trim()
    if (isHashed) {
      assert(salt, "Password salt has not been generated yet")
      const { ok, val: hashedPwVal } = await getHashedPassword(result, salt)
      if (!ok) throw new Error(hashedPwVal)
      result = hashedPwVal
    }
    return result
  }

  async checkPassword(password: string) {
    assert(this.isLoggedIn.value === TRUE, "Unauthorised")

    const hash = await this.getPassword()
    assert(hash, "Unauthorised")

    const { isTrimmed, isHashed } = await this.get()
    const plainText = isTrimmed ? password.trim() : password

    const isMatch = isHashed ? await compare(plainText, hash) : plainText === hash
    assert(isMatch, "Incorrect password")
  }

  /**
   * Returns the encrypted password if it is set, otherwise undefined
   */
  async getPassword() {
    const pw = await sessionStorage.get("password")
    if (!pw) return undefined
    return pw
  }

  async hasPassword() {
    return Boolean(await sessionStorage.get("password"))
  }
}

export const generateSalt = () => genSalt(13)

export const getHashedPassword = async (
  password: string,
  salt: string
): Promise<Result<string, string>> => {
  try {
    const derivedHash = await hash(password, salt)
    return Ok(derivedHash)
  } catch (error) {
    return Err(error as string)
  }
}

export const passwordStore = new PasswordStore("password", initialData)
