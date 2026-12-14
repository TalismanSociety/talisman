import { compact, u64 } from "@polkadot-api/substrate-bindings"
import { mergeUint8 } from "@polkadot-api/utils"

const PROOF_LENGTHS = {
  4: 5367, // ML-DSA-65, rotating
  5: 5367, // ML-DSA-65, fixed
  6: 1669, // Falcon-512, rotating
  7: 1669, // Falcon-512, fixed
  8: 3179, // Falcon-1024, rotating
  9: 3179, // Falcon-1024, fixed
} as const

/** The wire profile of a Bittensor post-quantum account, at byte 33 of its proof */
export type BittensorPqProfile = keyof typeof PROOF_LENGTHS

const ROTATING_PROFILES: ReadonlySet<BittensorPqProfile> = new Set([4, 6, 8])

const PROFILE_OFFSET = 33
const GENERATION_OFFSET = 34
const EXTRINSIC_V4_SIGNED = 0x84
const MULTI_ADDRESS_RAW = 0x02
const DESCRIPTOR_VERSION = 2

const isBittensorPqProfile = (profile: number | undefined): profile is BittensorPqProfile =>
  profile !== undefined && profile in PROOF_LENGTHS

export const getBittensorPqProofLength = (profile: BittensorPqProfile) => PROOF_LENGTHS[profile]

/** The signature field of a post-quantum transaction: `MultiSignature::Ed25519` holding 64 bytes of 0x4d */
export const BITTENSOR_PQ_SIGNATURE_PLACEHOLDER = mergeUint8([
  Uint8Array.of(0),
  new Uint8Array(64).fill(0x4d),
])

export const createBittensorPqTx = (proof: Uint8Array, extra: Uint8Array, callData: Uint8Array) => {
  const profile = proof[PROFILE_OFFSET]
  if (!isBittensorPqProfile(profile) || proof.length !== getBittensorPqProofLength(profile))
    throw new Error("Invalid post-quantum proof length")

  const body = mergeUint8([
    Uint8Array.of(EXTRINSIC_V4_SIGNED, MULTI_ADDRESS_RAW),
    compact.enc(proof.length),
    proof,
    BITTENSOR_PQ_SIGNATURE_PLACEHOLDER,
    extra,
    callData,
  ])
  return mergeUint8([compact.enc(body.length), body])
}

export const isBittensorPqRotatingProfile = (profile: BittensorPqProfile) =>
  ROTATING_PROFILES.has(profile)

/**
 * Bittensor charges registration weight for a rotating account's generation 0 proof, so the
 * stand-in proof of a rotating account carries the generation its next transaction signs with.
 */
export const getBittensorPqFeeEstimateProof = (
  accountId: Uint8Array,
  profile: BittensorPqProfile,
  generation = 0n
) => {
  const proof = new Uint8Array(getBittensorPqProofLength(profile))
  proof.set(accountId)
  proof[32] = DESCRIPTOR_VERSION
  proof[PROFILE_OFFSET] = profile
  proof.set(u64.enc(generation), GENERATION_OFFSET)
  return proof
}
