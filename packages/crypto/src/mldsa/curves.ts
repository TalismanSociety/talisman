import type { KeypairCurve } from "../types"

export const MLDSA_ROTATING_PROFILE = 4
export const MLDSA_FIXED_PROFILE = 5
export type MlDsaProfile = typeof MLDSA_ROTATING_PROFILE | typeof MLDSA_FIXED_PROFILE

export const getMlDsaCurveProfile = (curve: KeypairCurve): MlDsaProfile | null => {
  switch (curve) {
    case "bittensor-mldsa65":
      return MLDSA_FIXED_PROFILE
    case "bittensor-mldsa65-rotating":
      return MLDSA_ROTATING_PROFILE
    default:
      return null
  }
}

export const isMlDsaCurve = (curve: KeypairCurve) => getMlDsaCurveProfile(curve) !== null
