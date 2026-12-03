import { log } from "@common/log"

import { type Migration, MigrationFunction } from "../../../libs/migrations/types"
import { LegacyAccountOrigin } from "../../accounts/types"
import { reportError } from "../../analytics/errorReporting"
import { passwordStore } from "../../app/store.password"
import { decryptMnemonic } from "../../mnemonics/legacy/helpers"
import {
  getLegacyPjsAccountAddress,
  getLegacyPjsAccountEntries,
  type LegacyPjsAccountJson,
} from "../legacyPjsAccounts"
import { keyringStore } from "../store"

const LEGACY_MNEMONICS_KEY = "mnemonics"
const LEGACY_SINGLE_MNEMONIC_KEYS = ["nursery", "verifierCertificateMnemonic"] as const
const LEGACY_CONTACTS_KEY = "addressBook"
const LEGACY_PASSWORD_BACKUP_KEY = "passwordPjsBackup"

const LEGACY_LOGIN_ORIGIN = "ROOT"

type LegacyEncryptedMnemonic = { cipher?: string }

const LEGACY_ORIGINS_WITHOUT_SECRET: string[] = [
  "HARDWARE",
  "DCENT",
  LegacyAccountOrigin.Qr,
  LegacyAccountOrigin.Ledger,
  LegacyAccountOrigin.Signet,
  LegacyAccountOrigin.Watched,
]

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

const isAccountInKeyring = async (json: LegacyPjsAccountJson, password: string) => {
  const address = getLegacyPjsAccountAddress(json)
  if (LEGACY_ORIGINS_WITHOUT_SECRET.includes(json.meta.origin as string))
    return isInKeyring(address)
  return keyringOpensAccountSecret(address, password)
}

const isMnemonicInKeyring = async ({ cipher }: LegacyEncryptedMnemonic, password: string) => {
  if (!cipher) return true
  const decrypted = await decryptMnemonic(cipher, password)
  if (decrypted.err) return false
  try {
    const mnemonicId = await keyringStore.getExistingMnemonicId(decrypted.val)
    if (!mnemonicId) return false
    await keyringStore.getMnemonicText(mnemonicId, password)
    return true
  } catch {
    return false
  }
}

const isLoginRecordFor = (password: string) =>
  passwordStore.checkHashedPassword(password).then(
    () => true,
    () => false
  )

const removeAccountsInKeyring = async (password: string) => {
  const entries = await getLegacyPjsAccountEntries()
  const canRemoveLoginKeystore = await isLoginRecordFor(password)
  const keysToRemove: string[] = []
  for (const [key, json] of entries) {
    if (json.meta.origin === LEGACY_LOGIN_ORIGIN && !canRemoveLoginKeystore) continue
    if (await isAccountInKeyring(json, password).catch(() => false)) keysToRemove.push(key)
  }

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

const removeSingleMnemonic = async (storageKey: string, password: string) => {
  const { [storageKey]: mnemonic } = await chrome.storage.local.get(storageKey)
  if (!mnemonic) return 0
  if (!(await isMnemonicInKeyring(mnemonic, password))) return 1

  await chrome.storage.local.remove(storageKey)
  return 0
}

/**
 * Deletes what the keyring migration copied, once the keyring holds it. An entry the keyring
 * doesn't hold is kept. Never throws, so that a failure can't hold up the wallet.
 */
export const cleanupLegacyKeyring = async (password: string) => {
  try {
    const keptAccounts = await removeAccountsInKeyring(password)

    let keptMnemonics = await removeRecordEntries<LegacyEncryptedMnemonic>(
      LEGACY_MNEMONICS_KEY,
      (_id, mnemonic) => isMnemonicInKeyring(mnemonic, password)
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
  } catch (err) {
    log.error("Legacy keyring cleanup failed", { err })
    reportError(err)
  }
}

export const migrateCleanupLegacyKeyring: Migration = {
  forward: new MigrationFunction(({ password }) => cleanupLegacyKeyring(password)),
}
