import { decrypt } from "@metamask/browser-passworder"

import { checkLegacyKeystorePassword } from "../accounts/legacy"
import { keyringStore } from "../keyring/store"
import { appStore } from "./store.app"
import { passwordStore } from "./store.password"

/**
 * Where an accepted password was checked.
 * - `keyring`: the keyring's own check
 * - `keyring_record_removed`: the keyring's own check, and the unlock record of earlier versions
 *   was deleted
 * - `record_moved`: the keyring had no check, the earlier unlock record opened and moved into it
 * - `keystore_moved`: the keyring had no check and there was no unlock record, an account keystore
 *   of a wallet older than v1.19 opened and the password moved into the keyring
 * - `nothing_to_check`: the wallet stores nothing to check against, so this password becomes the
 *   wallet's
 */
export type PasswordCheck =
  | "keyring"
  | "keyring_record_removed"
  | "record_moved"
  | "keystore_moved"
  | "nothing_to_check"

/** `keyring_mismatch`: the password fails the keyring, but opens the earlier unlock record */
export type PasswordVerdict =
  | { result: "accepted"; check: PasswordCheck }
  | { result: "keyring_mismatch" }
  | { result: "incorrect" }

type UnlockRecord = { secret: string; check: string }

const accepted = (check: PasswordCheck): PasswordVerdict => ({ result: "accepted", check })
const INCORRECT: PasswordVerdict = { result: "incorrect" }

const opensUnlockRecord = async ({ secret, check }: UnlockRecord, hashedPw: string) => {
  try {
    const decrypted = (await decrypt(hashedPw, check)) as { secret?: string }
    return decrypted.secret === secret
  } catch {
    return false
  }
}

const moveIntoKeyring = (hashedPw: string) =>
  keyringStore.initialisePassword(hashedPw, (keyringItems) =>
    passwordStore.saveWithKeyring({}, keyringItems)
  )

const verifyWithoutRecord = async (hashedPw: string): Promise<PasswordVerdict> => {
  switch (await checkLegacyKeystorePassword(hashedPw)) {
    case "matched":
      await moveIntoKeyring(hashedPw)
      return accepted("keystore_moved")
    case "mismatched":
      return INCORRECT
    case "none":
      if (!(await appStore.getIsOnboarded())) return INCORRECT
      await moveIntoKeyring(hashedPw)
      return accepted("nothing_to_check")
  }
}

/**
 * Checks a transformed password against the keyring's password. A keyring with no password yet
 * takes it from what earlier versions stored, when the password opens that. Reads stored state
 * before each write, so it is safe to rerun after a crash at any point.
 */
export const verifyWalletPassword = async (hashedPw: string): Promise<PasswordVerdict> => {
  const { secret, check } = await passwordStore.get()
  const record = secret && check ? { secret, check } : undefined

  switch (await keyringStore.checkPassword(hashedPw)) {
    case "matched":
      if (!record) return accepted("keyring")
      await passwordStore.delete(["secret", "check"])
      return accepted("keyring_record_removed")
    case "mismatched":
      return record && (await opensUnlockRecord(record, hashedPw))
        ? { result: "keyring_mismatch" }
        : INCORRECT
    case "none":
      if (!record) return verifyWithoutRecord(hashedPw)
      if (!(await opensUnlockRecord(record, hashedPw))) return INCORRECT
      await moveIntoKeyring(hashedPw)
      return accepted("record_moved")
  }
}
