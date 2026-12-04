import { StorageProvider } from "../../../libs/Store"

type SeedPhraseData = {
  cipher?: string
  confirmed: boolean
}

export const createLegacySeedPhraseStore = () => new StorageProvider<SeedPhraseData>("nursery")

export const createLegacyVerifierCertificateMnemonicStore = () =>
  new StorageProvider<SeedPhraseData>("verifierCertificateMnemonic")
