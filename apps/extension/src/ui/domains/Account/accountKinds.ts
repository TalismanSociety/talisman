import {
  type AccountPlatform,
  BITTENSOR_PQ_CURVES,
  type BittensorPqCurve,
  type BittensorPqMode,
  type BittensorPqScheme,
  type KeypairCurve,
} from "@talismn/crypto"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

const QUANTUM_RESISTANT_KIND_IDS = {
  "bittensor-mldsa65": "quantum-resistant",
  "bittensor-mldsa65-rotating": "quantum-resistant-rotating",
  "bittensor-falcon512": "quantum-resistant-falcon512",
  "bittensor-falcon512-rotating": "quantum-resistant-falcon512-rotating",
  "bittensor-falcon1024": "quantum-resistant-falcon1024",
  "bittensor-falcon1024-rotating": "quantum-resistant-falcon1024-rotating",
} as const satisfies Record<BittensorPqCurve, string>

type QuantumResistantKindId = (typeof QUANTUM_RESISTANT_KIND_IDS)[BittensorPqCurve]

export type AccountKindId = "ethereum" | "substrate" | "solana" | QuantumResistantKindId

export type QuantumResistantScheme = BittensorPqScheme

export type AccountKind = {
  id: AccountKindId
  platform: AccountPlatform
  curve: KeypairCurve
  hasDerivationPath: boolean
  recoveryPhraseWords: 24 | null
  quantumResistant: { scheme: QuantumResistantScheme; mode: BittensorPqMode } | null
}

const QUANTUM_RESISTANT_KINDS = BITTENSOR_PQ_CURVES.map(
  ({ curve, scheme, mode }): AccountKind => ({
    id: QUANTUM_RESISTANT_KIND_IDS[curve],
    platform: "polkadot",
    curve,
    hasDerivationPath: false,
    recoveryPhraseWords: 24,
    quantumResistant: { scheme, mode },
  })
)

const ACCOUNT_KINDS_BY_ID = Object.fromEntries(
  [
    {
      id: "ethereum",
      platform: "ethereum",
      curve: "ethereum",
      hasDerivationPath: true,
      recoveryPhraseWords: null,
      quantumResistant: null,
    },
    {
      id: "substrate",
      platform: "polkadot",
      curve: "sr25519",
      hasDerivationPath: true,
      recoveryPhraseWords: null,
      quantumResistant: null,
    },
    {
      id: "solana",
      platform: "solana",
      curve: "solana",
      hasDerivationPath: true,
      recoveryPhraseWords: null,
      quantumResistant: null,
    },
    ...QUANTUM_RESISTANT_KINDS,
  ].map((kind) => [kind.id, kind])
) as Record<AccountKindId, AccountKind>

const ACCOUNT_KINDS = Object.values(ACCOUNT_KINDS_BY_ID)

export const ACCOUNT_KIND_CURVES = ACCOUNT_KINDS.map((kind) => kind.curve)

export const getAccountKind = (id: AccountKindId) => ACCOUNT_KINDS_BY_ID[id]

export const isQuantumResistantKind = (kind: AccountKind | undefined) => !!kind?.quantumResistant

export const getQuantumResistantKind = (scheme: QuantumResistantScheme, mode: BittensorPqMode) =>
  QUANTUM_RESISTANT_KINDS.find(
    ({ quantumResistant }) => quantumResistant?.scheme === scheme && quantumResistant.mode === mode
  ) as AccountKind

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
      case "quantum-resistant-falcon512":
      case "quantum-resistant-falcon512-rotating":
      case "quantum-resistant-falcon1024":
      case "quantum-resistant-falcon1024-rotating":
        return {
          createTitle: t("Create a new quantum-resistant account"),
          restriction: t(
            "Works on Bittensor only. Transactions cost more than with a Substrate account. It can't sign messages, and some dapps don't support it."
          ),
          addressHint: t(
            'Choose the scheme and key type you originally used (btcli calls rotating accounts "hashed"). The same recovery phrase gives a different address for each combination, and for a Substrate account.'
          ),
        }
    }
  }, [kind?.id, t])
}
