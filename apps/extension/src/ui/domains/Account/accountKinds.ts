import type { AccountPlatform, KeypairCurve } from "@talismn/crypto"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

export type AccountKindId =
  | "ethereum"
  | "substrate"
  | "solana"
  | "quantum-resistant"
  | "quantum-resistant-rotating"

export type AccountKind = {
  id: AccountKindId
  platform: AccountPlatform
  curve: KeypairCurve
  hasDerivationPath: boolean
  recoveryPhraseWords: 24 | null
}

const ACCOUNT_KINDS_BY_ID: Record<AccountKindId, AccountKind> = {
  "ethereum": {
    id: "ethereum",
    platform: "ethereum",
    curve: "ethereum",
    hasDerivationPath: true,
    recoveryPhraseWords: null,
  },
  "substrate": {
    id: "substrate",
    platform: "polkadot",
    curve: "sr25519",
    hasDerivationPath: true,
    recoveryPhraseWords: null,
  },
  "solana": {
    id: "solana",
    platform: "solana",
    curve: "solana",
    hasDerivationPath: true,
    recoveryPhraseWords: null,
  },
  "quantum-resistant": {
    id: "quantum-resistant",
    platform: "polkadot",
    curve: "bittensor-mldsa65",
    hasDerivationPath: false,
    recoveryPhraseWords: 24,
  },
  "quantum-resistant-rotating": {
    id: "quantum-resistant-rotating",
    platform: "polkadot",
    curve: "bittensor-mldsa65-rotating",
    hasDerivationPath: false,
    recoveryPhraseWords: 24,
  },
}

const ACCOUNT_KINDS = Object.values(ACCOUNT_KINDS_BY_ID)

export const ACCOUNT_KIND_CURVES = ACCOUNT_KINDS.map((kind) => kind.curve)

export const getAccountKind = (id: AccountKindId) => ACCOUNT_KINDS_BY_ID[id]

export const isQuantumResistantKind = (kind: AccountKind | undefined) =>
  kind?.id === "quantum-resistant" || kind?.id === "quantum-resistant-rotating"

export const getAccountKindFromCurve = (curve: KeypairCurve | null | undefined) =>
  ACCOUNT_KINDS.find((kind) => kind.curve === curve)

export const getDefaultAccountKind = (platform: AccountPlatform | null | undefined) =>
  ACCOUNT_KINDS.find((kind) => kind.platform === platform)

export const getAccountKindFromSearchParams = (params: URLSearchParams) => {
  const platform = params.get("platform") ?? params.get("type")
  const curve = params.get("curve")
  if (!curve) return getDefaultAccountKind(platform as AccountPlatform | null)
  const kind = getAccountKindFromCurve(curve as KeypairCurve)
  return kind?.platform === platform ? kind : undefined
}

export const useAccountKindText = (kind: AccountKind | undefined) => {
  const { t } = useTranslation()

  return useMemo(() => {
    switch (kind?.id) {
      case undefined:
        return { createTitle: t("Create a new account"), restriction: null, addressHint: null }
      case "ethereum":
        return {
          createTitle: t("Create a new {{type}} account", { type: "Ethereum" }),
          restriction: null,
          addressHint: null,
        }
      case "substrate":
        return {
          createTitle: t("Create a new {{type}} account", { type: t("Substrate") }),
          restriction: null,
          addressHint: null,
        }
      case "solana":
        return {
          createTitle: t("Create a new {{type}} account", { type: "Solana" }),
          restriction: null,
          addressHint: null,
        }
      case "quantum-resistant":
      case "quantum-resistant-rotating":
        return {
          createTitle: t("Create a new quantum-resistant account"),
          restriction: t(
            "Works on Bittensor only. Transactions cost more than with a Substrate account. It can't sign messages, and some dapps don't support it."
          ),
          addressHint: t(
            'Choose the key type you originally used (btcli calls rotating accounts "hashed"). The same recovery phrase gives a different address for each key type, and for a Substrate account.'
          ),
        }
    }
  }, [kind?.id, t])
}
