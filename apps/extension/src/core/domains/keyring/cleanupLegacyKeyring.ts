import { log } from "@common/log"
import { base64 } from "@talismn/crypto"
import { hexToU8a, isHexString, u8aConcat, u8aEq } from "@talismn/util"
import type { Subscription } from "rxjs"

import { reportError } from "../analytics/errorReporting"
import { passwordStore } from "../app/store.password"
import { decryptMnemonic } from "../mnemonics/legacy/helpers"
import { PKCS8_DIVIDER, PKCS8_HEADER } from "./getSecretKeyFromPjsJson"
import {
  getLegacyPjsAccountAddress,
  getLegacyPjsAccountEntries,
  type LegacyPjsAccountJson,
} from "./legacyPjsAccounts"
import { keyringStore } from "./store"

const LEGACY_ACCOUNT_KEY_PREFIX = "account:"
const LEGACY_MNEMONICS_KEY = "mnemonics"
const LEGACY_SINGLE_MNEMONIC_KEYS = ["nursery", "verifierCertificateMnemonic"] as const
const LEGACY_CONTACTS_KEY = "addressBook"
const LEGACY_PASSWORD_BACKUP_KEY = "passwordPjsBackup"
const CLEANUP_DONE_KEY = "legacyKeyringCleanedUp"

type LegacyEncryptedMnemonic = { cipher?: string }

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

/**
 * A phrase the session password can't open is under an earlier password: a password change
 * re-encrypts the keyring and leaves the legacy copy as it was.
 */
const isMnemonicDeletable = async ({ cipher }: LegacyEncryptedMnemonic, password: string) => {
  if (!cipher) return true
  const decrypted = await decryptMnemonic(cipher, password)
  if (decrypted.err) return true
  try {
    const mnemonicId = await keyringStore.getExistingMnemonicId(decrypted.val)
    if (!mnemonicId) return false
    await keyringStore.getMnemonicText(mnemonicId, password)
    return true
  } catch {
    return false
  }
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
  shouldRemove: (key: string, value: T) => Promise<boolean>
) => {
  const { [storageKey]: record = {} } = await chrome.storage.local.get(storageKey)
  const kept: Record<string, T> = {}
  for (const [key, value] of Object.entries(record as Record<string, T>))
    if (!(await shouldRemove(key, value))) kept[key] = value

  if (Object.keys(kept).length) await chrome.storage.local.set({ [storageKey]: kept })
  else await chrome.storage.local.remove(storageKey)

  return Object.keys(kept).length
}

const removeSingleMnemonic = async (storageKey: string, password: string) => {
  const { [storageKey]: mnemonic } = await chrome.storage.local.get(storageKey)
  if (!mnemonic) return 0
  if (!(await isMnemonicDeletable(mnemonic, password))) return 1

  await chrome.storage.local.remove(storageKey)
  return 0
}

const isWalletPassword = async (password: string) => {
  const isLoginRecordFor = await passwordStore.checkHashedPassword(password).then(
    () => true,
    () => false
  )
  return isLoginRecordFor && keyringStore.acceptsPassword(password)
}

/**
 * Deletes what the keyring migration copied, wherever the keyring opens its own copy with
 * `password`, and the recovery phrases under an earlier password. Copies it can't confirm are
 * kept for good. Returns false when the cleanup has to run again at a later unlock: the login
 * record or the keyring don't match `password` yet, or storage failed.
 */
export const cleanupLegacyKeyring = async (password: string) => {
  try {
    const { [CLEANUP_DONE_KEY]: isDone } = await chrome.storage.local.get(CLEANUP_DONE_KEY)
    if (isDone) return true
    if (!(await isWalletPassword(password))) return false

    const keptAccounts = await removeAccountsInKeyring(password)

    let keptMnemonics = await removeRecordEntries<LegacyEncryptedMnemonic>(
      LEGACY_MNEMONICS_KEY,
      (_id, mnemonic) => isMnemonicDeletable(mnemonic, password)
    )
    for (const key of LEGACY_SINGLE_MNEMONIC_KEYS)
      keptMnemonics += await removeSingleMnemonic(key, password)

    const keptContacts = await removeRecordEntries(LEGACY_CONTACTS_KEY, isInKeyring)

    if (keptAccounts || keptMnemonics || keptContacts)
      log.warn("Legacy keyring entries missing from the keyring were kept", {
        keptAccounts,
        keptMnemonics,
        keptContacts,
      })

    if (!keptAccounts && !keptMnemonics)
      await chrome.storage.local.remove(LEGACY_PASSWORD_BACKUP_KEY)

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
