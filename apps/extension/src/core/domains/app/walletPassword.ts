import { log } from "@common/log"
import { decrypt } from "@metamask/browser-passworder"

import { checkLegacyKeystorePassword } from "../accounts/legacy"
import { keyringStore } from "../keyring/store"
import { checkLegacyPhrasePassword } from "../mnemonics/legacy/checkPassword"
import { appStore } from "./store.app"
import { type LegacyUnlockRecord, passwordStore } from "./store.password"

export type PasswordCheck =
  | "keyring"
  | "keyring_record_removed"
  | "record_moved"
  | "keystore_moved"
  | "phrase_moved"
  | "nothing_to_check"

export type PasswordVerdict =
  | { result: "accepted"; check: PasswordCheck }
  | { result: "keyring_mismatch" }
  | { result: "incorrect" }

const accepted = (check: PasswordCheck): PasswordVerdict => ({ result: "accepted", check })
const INCORRECT: PasswordVerdict = { result: "incorrect" }

const opensUnlockRecord = async (
  { secret, check }: Required<LegacyUnlockRecord>,
  hashedPw: string
) => {
  try {
    const decrypted = (await decrypt(hashedPw, check)) as { secret?: string }
    return decrypted.secret === secret
  } catch {
    return false
  }
}

const deleteUnlockRecord = async () => {
  try {
    await passwordStore.delete(["secret", "check"])
    return true
  } catch (cause) {
    log.error("The earlier unlock record could not be deleted", { cause })
    return false
  }
}

const moveIntoKeyring = async (hashedPw: string) => {
  await keyringStore.initialisePassword(hashedPw)
  await deleteUnlockRecord()
}

const verifyWithoutLegacySecrets = async (
  hashedPw: string,
  record: Required<LegacyUnlockRecord> | undefined
): Promise<PasswordVerdict> => {
  if (record) {
    if (!(await opensUnlockRecord(record, hashedPw))) return INCORRECT
    await moveIntoKeyring(hashedPw)
    return accepted("record_moved")
  }
  if (!(await appStore.getIsOnboarded())) return INCORRECT
  await moveIntoKeyring(hashedPw)
  return accepted("nothing_to_check")
}

const verifyWithLegacySecrets = async (
  hashedPw: string,
  record: Required<LegacyUnlockRecord> | undefined
): Promise<PasswordVerdict> => {
  switch (await checkLegacyKeystorePassword(hashedPw)) {
    case "matched":
      await moveIntoKeyring(hashedPw)
      return accepted("keystore_moved")
    case "mismatched":
      return INCORRECT
    case "no_encrypted_account":
      break
  }

  switch (await checkLegacyPhrasePassword(hashedPw)) {
    case "matched":
      await moveIntoKeyring(hashedPw)
      return accepted("phrase_moved")
    case "mismatched":
      return INCORRECT
    case "no_phrase":
      return verifyWithoutLegacySecrets(hashedPw, record)
  }
}

export const verifyWalletPassword = async (hashedPw: string): Promise<PasswordVerdict> => {
  const { secret, check } = await passwordStore.get()
  const record = secret && check ? { secret, check } : undefined

  switch (await keyringStore.checkPassword(hashedPw)) {
    case "matched":
      if (!record) return accepted("keyring")
      return accepted((await deleteUnlockRecord()) ? "keyring_record_removed" : "keyring")
    case "mismatched":
      return record && (await opensUnlockRecord(record, hashedPw))
        ? { result: "keyring_mismatch" }
        : INCORRECT
    case "no_password":
      return verifyWithLegacySecrets(hashedPw, record)
  }
}
