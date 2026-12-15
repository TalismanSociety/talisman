import { createFalconApi, type FalconBackend } from "./api"
import { nativeBackend } from "./nativeBackend"

export type { FalconBackend } from "./api"
export * from "./profiles"

let backend: FalconBackend = nativeBackend

/**
 * Installs the app's native build of the crate in `rust/`. Until an app calls it, Falcon is
 * unavailable: `isFalconAvailable()` returns `false` and the other calls throw. Call it once,
 * before anything derives or signs with a Falcon key.
 */
export const setFalconBackend = (next: FalconBackend) => {
  backend = next
}

export const { isFalconAvailable, getFalconPublicKey, signFalconDigest, verifyFalconDigest } =
  createFalconApi({
    isAvailable: () => backend.isAvailable(),
    publicKey: (profile, seed) => backend.publicKey(profile, seed),
    signDigest: (profile, seed, digest, randomness) =>
      backend.signDigest(profile, seed, digest, randomness),
    verifyDigest: (profile, publicKey, digest, signature) =>
      backend.verifyDigest(profile, publicKey, digest, signature),
  })
