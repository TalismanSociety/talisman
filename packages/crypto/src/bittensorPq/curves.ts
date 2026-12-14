import type { KeypairCurve } from "../types"

const ascii = (text: string) => new TextEncoder().encode(text)

const domains = (prefix: string) => ({
  derive: ascii(`${prefix}/derive`),
  key: ascii(`${prefix}/key`),
  account: ascii(`${prefix}/account`),
  transaction: ascii(`${prefix}/transaction`),
})

type BittensorPqSchemeInfo = {
  domains: ReturnType<typeof domains>
  publicKeyLength: number
  signatureLength: number
  /** The algorithm byte that a key commitment binds: ML-DSA-65 keeps 4 for both of its profiles. */
  commitmentAlgorithm: (profile: number) => number
  /** How a subtensor runtime names the scheme: its `HashedAccounts` profiles constant and registration descriptor variant */
  runtime: {
    profilesConstant: "MldsaAccountProfiles" | "FalconAccountProfiles"
    registrationVariant: "MlDsa65" | "Falcon"
  }
}

const FALCON_RUNTIME = {
  profilesConstant: "FalconAccountProfiles",
  registrationVariant: "Falcon",
} as const

export const BITTENSOR_PQ_SCHEMES = {
  "ML-DSA-65": {
    domains: domains("bittensor/ms/v2"),
    publicKeyLength: 1952,
    signatureLength: 3309,
    commitmentAlgorithm: () => 4,
    runtime: { profilesConstant: "MldsaAccountProfiles", registrationVariant: "MlDsa65" },
  },
  "Falcon-512": {
    domains: domains("bittensor/falcon/v1"),
    publicKeyLength: 897,
    signatureLength: 666,
    commitmentAlgorithm: (profile) => profile,
    runtime: FALCON_RUNTIME,
  },
  "Falcon-1024": {
    domains: domains("bittensor/falcon/v1"),
    publicKeyLength: 1793,
    signatureLength: 1280,
    commitmentAlgorithm: (profile) => profile,
    runtime: FALCON_RUNTIME,
  },
} as const satisfies Record<string, BittensorPqSchemeInfo>

export type BittensorPqScheme = keyof typeof BITTENSOR_PQ_SCHEMES

export type BittensorPqMode = "fixed" | "rotating"

type BittensorPqCurveDefinition = {
  curve: KeypairCurve
  scheme: BittensorPqScheme
  mode: BittensorPqMode
  profile: number
}

export const BITTENSOR_PQ_CURVES = [
  { curve: "bittensor-mldsa65", scheme: "ML-DSA-65", mode: "fixed", profile: 5 },
  { curve: "bittensor-mldsa65-rotating", scheme: "ML-DSA-65", mode: "rotating", profile: 4 },
  { curve: "bittensor-falcon512", scheme: "Falcon-512", mode: "fixed", profile: 7 },
  { curve: "bittensor-falcon512-rotating", scheme: "Falcon-512", mode: "rotating", profile: 6 },
  { curve: "bittensor-falcon1024", scheme: "Falcon-1024", mode: "fixed", profile: 9 },
  { curve: "bittensor-falcon1024-rotating", scheme: "Falcon-1024", mode: "rotating", profile: 8 },
] as const satisfies readonly BittensorPqCurveDefinition[]

export type BittensorPqCurve = (typeof BITTENSOR_PQ_CURVES)[number]["curve"]
export type BittensorPqProfile = (typeof BITTENSOR_PQ_CURVES)[number]["profile"]
export type BittensorPqCurveInfo = (typeof BITTENSOR_PQ_CURVES)[number]

export const getBittensorPqCurve = (curve: KeypairCurve): BittensorPqCurveInfo | null =>
  BITTENSOR_PQ_CURVES.find((definition) => definition.curve === curve) ?? null

export const getBittensorPqCurveByProfile = (profile: number): BittensorPqCurveInfo | null =>
  BITTENSOR_PQ_CURVES.find((definition) => definition.profile === profile) ?? null

export const isBittensorPqCurve = (curve: KeypairCurve): curve is BittensorPqCurve =>
  getBittensorPqCurve(curve) !== null

type BittensorPqCurveInfoOf = {
  [C in BittensorPqCurve]: Extract<BittensorPqCurveInfo, { curve: C }>
}

export const BITTENSOR_PQ_CURVE_INFO = Object.fromEntries(
  BITTENSOR_PQ_CURVES.map((definition) => [definition.curve, definition])
) as BittensorPqCurveInfoOf
