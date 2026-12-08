import { decrypt } from "@metamask/browser-passworder"

import {
  hasAppliedMigration,
  SINGLE_PHRASE_MIGRATION,
} from "../../../libs/migrations/appliedMigrations"
import { mnemonicsStore } from "./store.mnemonics"

type LegacyPhrase = { cipher?: string } | undefined

const opensCipher = async (cipher: string, password: string) => {
  try {
    await decrypt(password, cipher)
    return true
  } catch {
    return false
  }
}

const ciphersOf = (phrases: LegacyPhrase[]) =>
  phrases.flatMap((phrase) => (phrase?.cipher ? [phrase.cipher] : []))

/**
 * Version 1.19 copied the single phrase stores into `mnemonics` and left them behind, and a later
 * password change re-encrypted only `mnemonics`: those copies count only until that migration has applied.
 */
const getLegacyPhraseCiphers = async () => {
  const ciphers = ciphersOf(Object.values(await mnemonicsStore.get()))
  if (ciphers.length) return ciphers
  if (await hasAppliedMigration(SINGLE_PHRASE_MIGRATION)) return []

  const { nursery, verifierCertificateMnemonic } = await chrome.storage.local.get([
    "nursery",
    "verifierCertificateMnemonic",
  ])
  return ciphersOf([nursery, verifierCertificateMnemonic] as LegacyPhrase[])
}

export const checkLegacyPhrasePassword = async (
  password: string
): Promise<"matched" | "mismatched" | "no_phrase"> => {
  const ciphers = await getLegacyPhraseCiphers()
  if (!ciphers.length) return "no_phrase"

  for (const cipher of ciphers) if (await opensCipher(cipher, password)) return "matched"
  return "mismatched"
}
