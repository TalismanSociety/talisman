import { compact } from "@polkadot-api/substrate-bindings"
import { mergeUint8 } from "@polkadot-api/utils"

/** Bittensor ML-DSA-65 account profiles: rotating keys (4) or a fixed key (5) */
export type MlDsaProfile = 4 | 5

export const MLDSA_PROOF_LENGTH = 5367

const EXTRINSIC_V4_SIGNED = 0x84
const MULTI_ADDRESS_RAW = 0x02
const DESCRIPTOR_VERSION = 2

/** The signature field of an ML-DSA transaction: `MultiSignature::Ed25519` holding 64 bytes of 0x4d */
export const MLDSA_SIGNATURE_PLACEHOLDER = mergeUint8([
  Uint8Array.of(0),
  new Uint8Array(64).fill(0x4d),
])

export const createMlDsaTx = (proof: Uint8Array, extra: Uint8Array, callData: Uint8Array) => {
  if (proof.length !== MLDSA_PROOF_LENGTH) throw new Error("Invalid ML-DSA proof length")

  const body = mergeUint8([
    Uint8Array.of(EXTRINSIC_V4_SIGNED, MULTI_ADDRESS_RAW),
    compact.enc(proof.length),
    proof,
    MLDSA_SIGNATURE_PLACEHOLDER,
    extra,
    callData,
  ])
  return mergeUint8([compact.enc(body.length), body])
}

export const getMlDsaFeeEstimateProof = (accountId: Uint8Array, profile: MlDsaProfile) => {
  const proof = new Uint8Array(MLDSA_PROOF_LENGTH)
  proof.set(accountId)
  proof[32] = DESCRIPTOR_VERSION
  proof[33] = profile
  return proof
}
