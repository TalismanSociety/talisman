import { shake256 } from "@noble/hashes/sha3.js"
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js"
import {
  type FalconProfile,
  getFalconPublicKey,
  isFalconAvailable,
  signFalconDigest,
  verifyFalconDigest,
} from "@talismn/seeded-falcon"
import { Bytes } from "scale-ts"

import { concat } from "./bytes"
import type { BittensorPqScheme } from "./curves"

type SignArgs = {
  profile: number
  keySeed: Uint8Array
  publicKey: Uint8Array
  transcript: Uint8Array
  randomness: Uint8Array
}

type VerifyArgs = {
  profile: number
  publicKey: Uint8Array
  transcript: Uint8Array
  signature: Uint8Array
}

type BittensorPqSigner = {
  /** False where the platform cannot run the scheme, such as Falcon on React Native until a native build plugs in. */
  isAvailable: () => boolean
  publicKeyFromSeed: (profile: number, keySeed: Uint8Array) => Uint8Array
  /** Signs `transaction domain ‖ header ‖ payload`. */
  sign: (args: SignArgs) => Uint8Array
  verify: (args: VerifyArgs) => boolean
}

const ascii = (text: string) => new TextEncoder().encode(text)

const MLDSA_TRANSACTION_CONTEXT = ascii("bittensor/ms/v2/tx")

const mlDsaSigner: BittensorPqSigner = {
  isAvailable: () => true,
  publicKeyFromSeed: (_, keySeed) => {
    const { publicKey, secretKey } = ml_dsa65.keygen(keySeed)
    secretKey.fill(0)
    return publicKey
  },
  sign: ({ keySeed, transcript, randomness }) => {
    const { secretKey } = ml_dsa65.keygen(keySeed)
    try {
      return ml_dsa65.sign(transcript, secretKey, {
        context: MLDSA_TRANSACTION_CONTEXT,
        extraEntropy: randomness,
      })
    } finally {
      secretKey.fill(0)
    }
  },
  verify: ({ publicKey, transcript, signature }) =>
    ml_dsa65.verify(signature, transcript, publicKey, { context: MLDSA_TRANSACTION_CONTEXT }),
}

const FALCON_VERSION = 2
const FALCON_MESSAGE_DOMAIN = ascii("bittensor/falcon/v1/message")
const FALCON_TRANSACTION_CONTEXT = Bytes().enc(ascii("bittensor/falcon/v1/tx"))

const falconDigest = (profile: number, publicKey: Uint8Array, transcript: Uint8Array) =>
  shake256(
    concat(
      FALCON_MESSAGE_DOMAIN,
      Uint8Array.of(FALCON_VERSION, profile),
      FALCON_TRANSACTION_CONTEXT,
      publicKey,
      transcript
    ),
    { dkLen: 64 }
  )

const falconSigner: BittensorPqSigner = {
  isAvailable: isFalconAvailable,
  publicKeyFromSeed: (profile, keySeed) => getFalconPublicKey(profile as FalconProfile, keySeed),
  sign: ({ profile, keySeed, publicKey, transcript, randomness }) =>
    signFalconDigest(
      profile as FalconProfile,
      keySeed,
      falconDigest(profile, publicKey, transcript),
      randomness
    ),
  verify: ({ profile, publicKey, transcript, signature }) =>
    verifyFalconDigest(
      profile as FalconProfile,
      publicKey,
      falconDigest(profile, publicKey, transcript),
      signature
    ),
}

export const BITTENSOR_PQ_SIGNERS: Record<BittensorPqScheme, BittensorPqSigner> = {
  "ML-DSA-65": mlDsaSigner,
  "Falcon-512": falconSigner,
  "Falcon-1024": falconSigner,
}

export const isBittensorPqSchemeAvailable = (scheme: BittensorPqScheme) =>
  BITTENSOR_PQ_SIGNERS[scheme].isAvailable()
