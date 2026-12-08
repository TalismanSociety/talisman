import {
  FALCON_DIGEST_LENGTH,
  FALCON_RANDOMNESS_LENGTH,
  FALCON_SEED_LENGTH,
  type FalconProfile,
  getFalconLengths,
} from "./profiles"

/**
 * The calls that need the Rust crate in `rust/`, on raw bytes whose lengths the API has checked.
 * Every build of the crate (wasm, native) implements them through its C exports.
 */
export type FalconBackend = {
  isAvailable: () => boolean
  publicKey: (profile: FalconProfile, seed: Uint8Array) => Uint8Array
  signDigest: (
    profile: FalconProfile,
    seed: Uint8Array,
    digest: Uint8Array,
    randomness: Uint8Array
  ) => Uint8Array
  verifyDigest: (
    profile: FalconProfile,
    publicKey: Uint8Array,
    digest: Uint8Array,
    signature: Uint8Array
  ) => boolean
}

const assertLength = (name: string, bytes: Uint8Array, length: number) => {
  if (bytes.length !== length) throw new Error(`A Falcon ${name} is ${length} bytes`)
}

export const createFalconApi = (backend: FalconBackend) => ({
  isFalconAvailable: () => backend.isAvailable(),

  getFalconPublicKey: (profile: FalconProfile, seed: Uint8Array) => {
    getFalconLengths(profile)
    assertLength("seed", seed, FALCON_SEED_LENGTH)
    return backend.publicKey(profile, seed)
  },

  signFalconDigest: (
    profile: FalconProfile,
    seed: Uint8Array,
    digest: Uint8Array,
    randomness: Uint8Array
  ) => {
    getFalconLengths(profile)
    assertLength("seed", seed, FALCON_SEED_LENGTH)
    assertLength("digest", digest, FALCON_DIGEST_LENGTH)
    assertLength("signing randomness", randomness, FALCON_RANDOMNESS_LENGTH)
    return backend.signDigest(profile, seed, digest, randomness)
  },

  verifyFalconDigest: (
    profile: FalconProfile,
    publicKey: Uint8Array,
    digest: Uint8Array,
    signature: Uint8Array
  ) => {
    const lengths = getFalconLengths(profile)
    if (
      publicKey.length !== lengths.publicKey ||
      digest.length !== FALCON_DIGEST_LENGTH ||
      signature.length !== lengths.signature
    )
      return false
    return backend.verifyDigest(profile, publicKey, digest, signature)
  },
})
