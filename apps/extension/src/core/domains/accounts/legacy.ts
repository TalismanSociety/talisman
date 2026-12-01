import { getSecretKeyFromPjsJson } from "../keyring/getSecretKeyFromPjsJson"
import { getLegacyPjsAccounts, type LegacyPjsAccountJson } from "../keyring/legacyPjsAccounts"

const isEncrypted = ({ encoding }: LegacyPjsAccountJson) =>
  [encoding.type].flat().includes("xsalsa20-poly1305")

export const checkLegacyKeystorePassword = async (
  password: string
): Promise<"matched" | "mismatched" | "no_encrypted_account"> => {
  const keystore = (await getLegacyPjsAccounts()).find(isEncrypted)
  if (!keystore) return "no_encrypted_account"

  try {
    getSecretKeyFromPjsJson(keystore, password)
    return "matched"
  } catch {
    return "mismatched"
  }
}
