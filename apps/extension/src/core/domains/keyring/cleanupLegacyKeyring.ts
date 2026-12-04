import { log } from "@common/log"
import { base64 } from "@talismn/crypto"
import { hexToU8a, isHexString, u8aConcat, u8aEq } from "@talismn/util"
import type { Subscription } from "rxjs"

import { reportError } from "../analytics/errorReporting"
import { passwordStore } from "../app/store.password"
import { PKCS8_DIVIDER, PKCS8_HEADER } from "./getSecretKeyFromPjsJson"
import {
  getLegacyPjsAccountAddress,
  getLegacyPjsAccountEntries,
  type LegacyPjsAccountJson,
} from "./legacyPjsAccounts"
import { keyringStore } from "./store"

const LEGACY_ACCOUNT_KEY_PREFIX = "account:"
const LEGACY_MNEMONIC_KEYS = ["mnemonics", "nursery", "verifierCertificateMnemonic"]
const LEGACY_CONTACTS_KEY = "addressBook"
const LEGACY_PASSWORD_BACKUP_KEY = "passwordPjsBackup"
const CLEANUP_DONE_KEY = "legacyKeyringCleanedUp"

/**
 * polkadot-js saved an account without a secret (watched, ledger, QR) unencrypted, as a pkcs8
 * with an empty secret: header, divider, then the public key that also names its storage key.
 */
const holdsNoSecret = (storageKey: string, json: LegacyPjsAccountJson) => {
  const encodingTypes = [json.encoding.type].flat()
  if (encodingTypes.length !== 1 || encodingTypes[0] !== "none") return false

  const payload = isHexString(json.encoded) ? hexToU8a(json.encoded) : base64.decode(json.encoded)
  const publicKey = hexToU8a(storageKey.slice(LEGACY_ACCOUNT_KEY_PREFIX.length))
  return u8aEq(payload, u8aConcat(PKCS8_HEADER, PKCS8_DIVIDER, publicKey))
}

const isInKeyring = async (address: string) => {
  try {
    return !!(await keyringStore.getAccount(address))
  } catch {
    return false
  }
}

const keyringOpensAccountSecret = async (address: string, password: string) => {
  try {
    const secretKey = await keyringStore.getAccountSecretKey(address, password)
    secretKey.fill(0)
    return true
  } catch {
    return false
  }
}

const isAccountInKeyring = async (
  storageKey: string,
  json: LegacyPjsAccountJson,
  password: string
) => {
  const address = getLegacyPjsAccountAddress(json)
  if (holdsNoSecret(storageKey, json)) return isInKeyring(address)
  return keyringOpensAccountSecret(address, password)
}

const removeAccountsInKeyring = async (password: string) => {
  const entries = await getLegacyPjsAccountEntries()
  const keysToRemove: string[] = []
  for (const [key, json] of entries)
    if (await isAccountInKeyring(key, json, password).catch(() => false)) keysToRemove.push(key)

  await chrome.storage.local.remove(keysToRemove)
  return entries.length - keysToRemove.length
}

const removeRecordEntries = async <T>(
  storageKey: string,
  isHeldByKeyring: (key: string, value: T) => Promise<boolean>
) => {
  const { [storageKey]: record = {} } = await chrome.storage.local.get(storageKey)
  const kept: Record<string, T> = {}
  for (const [key, value] of Object.entries(record as Record<string, T>))
    if (!(await isHeldByKeyring(key, value))) kept[key] = value

  if (Object.keys(kept).length) await chrome.storage.local.set({ [storageKey]: kept })
  else await chrome.storage.local.remove(storageKey)

  return Object.keys(kept).length
}

const isLoginRecordFor = (password: string) =>
  passwordStore.checkHashedPassword(password).then(
    () => true,
    () => false
  )

/**
 * Deletes what the keyring migration copied: each account wherever the keyring opens its own copy
 * with `password`, and every recovery phrase, since a migration pass only completes once all of
 * them are in the keyring. Accounts it can't confirm are kept for good. Returns false when the cleanup has to
 * run again at a later unlock: the login record doesn't match `password` yet, or storage failed.
 */
export const cleanupLegacyKeyring = async (password: string) => {
  try {
    const { [CLEANUP_DONE_KEY]: isDone } = await chrome.storage.local.get(CLEANUP_DONE_KEY)
    if (isDone) return true
    if (!(await isLoginRecordFor(password))) return false

    const keptAccounts = await removeAccountsInKeyring(password)

    await chrome.storage.local.remove(LEGACY_MNEMONIC_KEYS)
    const keptContacts = await removeRecordEntries(LEGACY_CONTACTS_KEY, isInKeyring)

    if (keptAccounts || keptContacts)
      log.warn("Legacy keyring entries missing from the keyring were kept", {
        keptAccounts,
        keptContacts,
      })

    if (!keptAccounts) await chrome.storage.local.remove(LEGACY_PASSWORD_BACKUP_KEY)

    await chrome.storage.local.set({ [CLEANUP_DONE_KEY]: true })
    return true
  } catch (err) {
    log.error("Legacy keyring cleanup failed", { err })
    reportError(err)
    return false
  }
}

let unlockSubscription: Subscription | undefined

/** Runs the cleanup at this unlock and at each later one, until it's done. */
export const cleanupLegacyKeyringOnEachUnlock = () => {
  if (unlockSubscription) return

  let isRunning = false
  unlockSubscription = passwordStore.isLoggedIn.subscribe(async (isLoggedIn) => {
    if (isLoggedIn !== "TRUE" || isRunning) return
    isRunning = true
    try {
      const password = await passwordStore.getPassword()
      if (password && (await cleanupLegacyKeyring(password))) {
        unlockSubscription?.unsubscribe()
        unlockSubscription = undefined
      }
    } finally {
      isRunning = false
    }
  })
}
