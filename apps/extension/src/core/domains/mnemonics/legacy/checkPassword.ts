import { decrypt } from "@metamask/browser-passworder"

import { createLegacySeedPhraseStore, createLegacyVerifierCertificateMnemonicStore } from "./store"
import { mnemonicsStore } from "./store.mnemonics"

const opensCipher = async (cipher: string, password: string) => {
  try {
    await decrypt(password, cipher)
    return true
  } catch {
    return false
  }
}

const ciphersOf = (phrases: { cipher?: string }[]) =>
  phrases.flatMap(({ cipher }) => (cipher ? [cipher] : []))

/**
 * Version 1.19 copied the single phrase stores into `mnemonics` and left them behind, and a later
 * password change re-encrypted only `mnemonics`: those copies count only when it holds no phrase.
 */
const getLegacyPhraseCiphers = async () => {
  const ciphers = ciphersOf(Object.values(await mnemonicsStore.get()))
  if (ciphers.length) return ciphers

  return ciphersOf([
    await createLegacySeedPhraseStore().get(),
    await createLegacyVerifierCertificateMnemonicStore().get(),
  ])
}

export const checkLegacyPhrasePassword = async (
  password: string
): Promise<"matched" | "mismatched" | "no_phrase"> => {
  const ciphers = await getLegacyPhraseCiphers()
  if (!ciphers.length) return "no_phrase"

  for (const cipher of ciphers) if (await opensCipher(cipher, password)) return "matched"
  return "mismatched"
}
