import { ed25519, ristretto255 } from "@noble/curves/ed25519.js"
import { blake2b } from "@noble/hashes/blake2.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256, sha512 } from "@noble/hashes/sha2.js"
import { shake256 } from "@noble/hashes/sha3.js"
import { base58, hex } from "@scure/base"
import { mnemonicToSeedSync } from "@scure/bip39"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  FALCON512_FIXED_PROFILE,
  FALCON512_ROTATING_PROFILE,
  FALCON1024_FIXED_PROFILE,
  FALCON1024_ROTATING_PROFILE,
  type FalconProfile,
  getFalconLengths,
  getFalconPublicKey,
  isFalconAvailable,
  signFalconDigest,
  verifyFalconDigest,
} from "."

const ascii = (text: string) => new TextEncoder().encode(text)
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]))
const u64 = (value: number) => {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), true)
  return bytes
}

const deriveSeed = (master: Uint8Array, profile: FalconProfile, index: number) =>
  hkdf(
    sha512,
    master,
    ascii("bittensor/falcon/v1/derive"),
    concat(Uint8Array.of(2, profile, 0), u64(index)),
    32
  )
const commitment = (profile: FalconProfile, publicKey: Uint8Array) =>
  shake256(concat(ascii("bittensor/falcon/v1/key"), Uint8Array.of(2, profile), publicKey), {
    dkLen: 64,
  })
const commitmentAt = (master: Uint8Array, profile: FalconProfile, index: number) =>
  commitment(profile, getFalconPublicKey(profile, deriveSeed(master, profile, index)))
const accountId = (descriptor: Uint8Array) =>
  blake2b(concat(ascii("bittensor/falcon/v1/account"), descriptor), { dkLen: 32 })
const decodesAsPoint = (decode: () => unknown) => {
  try {
    decode()
    return true
  } catch {
    return false
  }
}
const isLegacyPublicKey = (id: Uint8Array) =>
  decodesAsPoint(() => ed25519.Point.fromBytes(id, true)) ||
  decodesAsPoint(() => ristretto255.Point.fromBytes(id))
const ss58 = (id: Uint8Array) => {
  const prefixed = concat(Uint8Array.of(42), id)
  const checksum = blake2b(concat(ascii("SS58PRE"), prefixed), { dkLen: 64 }).subarray(0, 2)
  return base58.encode(concat(prefixed, checksum))
}

const fixedDescriptor = (master: Uint8Array, profile: FalconProfile) => {
  for (let index = 0; index < 256; index++) {
    const descriptor = concat(Uint8Array.of(2, profile), commitmentAt(master, profile, index))
    if (!isLegacyPublicKey(accountId(descriptor))) return descriptor
  }
  throw new Error("no admissible key")
}

// falcon_recovery_vectors in subtensor 3efc1d78c sdk/bittensor-core/src/keys/falcon.rs
const MASTER = mnemonicToSeedSync([...Array(23).fill("abandon"), "art"].join(" ")).slice(0, 32)

describe("Bittensor's recovery vectors", () => {
  it.each([
    [
      FALCON512_FIXED_PROFILE,
      "5E4K2QqtgunUxVAq6H5aXPeVw3TSmRECei3voYM5zVNbpSYS",
      "0207f6aa11c692344eef51a0aa4b3db0c1f1eec8e8d1693a39572ff1a155deb380fc2002ebf57dcb5b1ca239413440a73214e85027efa38fcef4597b5743da793a21",
    ],
    [
      FALCON1024_FIXED_PROFILE,
      "5GtkHzJ1aq8hrAzq3baviawc8tr8fPhwCrbdMiyLUo4R8kkG",
      "0209193b47f776273b8a416ee35ff87560011ccd612653de9eb66c536bb36f961502ffb92256cf74422768dd08fd919fd1ac1202fb9ccbb79095d15e569620b5cdf7",
    ],
  ] as const)("derives the fixed profile %i account", (profile, address, descriptor) => {
    const derived = fixedDescriptor(MASTER, profile)

    expect(hex.encode(derived)).toBe(descriptor)
    expect(ss58(accountId(derived))).toBe(address)
  })

  it.each([
    [
      FALCON512_ROTATING_PROFILE,
      "5DvQ46TL3ozmzCALgWEeZASZMqBs7YD53dRHBB4a5bbzjRSJ",
      "02065c7137cd27990fee7911e060de0483e2bbb8932cc0213f4cbb51f1dfd4be07b06fa137850c079f83b1dcfbb0d6652395da0dd1f1243bff58f571a4f0c445fec7",
      "990e37be1e3dbec2d835758e5f2bb275e35a8c1a38bbb5a3aa612579dd5abe1f85a7393d3f29d94b0d17e5e996490eaf3b54c14070ea056b0533284cb75a1cf0",
      "9500a972b5e8fc4f32d81ba606034d26a57d147cbf1642808f478aeb179e5e043f1dd07be3ff1b53014c7da9ac840f9a464a76540224abe7c635f2685fa3213c",
    ],
    [
      FALCON1024_ROTATING_PROFILE,
      "5DG14D3g6n5gbhBvaUysEASNGzHKRhZc4748BzsvQRbbxcSy",
      "0208175720b8870ecd47bbe45a266b0b46d9d51cc39bbcf966f87b19d3bc6c1d62caae2e78352d74b466a48d36660fda4dd44f83fe86377ce3ebc8d6ad58fb04e8b9",
      "a451e7283265e526714c8c115de3e86ee51a8bc94819ed3e03726a5f03e48aa0e15d075deab38e06b3e58b64aaba36dd5a973b675f5bbf25a16bcab6a41d5c51",
      "9e8c3e68c420d8d70f361bbcf9a268657d7d02ffb036e0799d51afbe61443ca66a477011ef81be6ce2608a779e0567bf9dafca04bbbfdba42d0b3d6aa93e272b",
    ],
  ] as const)(
    "derives the rotating profile %i account and its generation 7 and 8 keys",
    (profile, address, descriptor, current, next) => {
      const derived = concat(Uint8Array.of(2, profile), commitmentAt(MASTER, profile, 0))

      expect(hex.encode(derived)).toBe(descriptor)
      expect(ss58(accountId(derived))).toBe(address)
      expect(hex.encode(commitmentAt(MASTER, profile, 7))).toBe(current)
      expect(hex.encode(commitmentAt(MASTER, profile, 8))).toBe(next)
    }
  )
})

describe("the default entry", () => {
  it("reports Falcon as available where WebAssembly runs", () => {
    expect(isFalconAvailable()).toBe(true)
  })
})

describe("public keys", () => {
  // sha256 of subtensor_hashed::falcon::public_key_from_seed(profile, [7; 32]), from
  // packages/crypto/test-vectors/falcon (see its README)
  it.each([
    [FALCON512_FIXED_PROFILE, "5112ad70b3514cfcadfe139fb3621eae3f80f6ac7a176db1fcf167d90cad1d9c"],
    [
      FALCON512_ROTATING_PROFILE,
      "6895eec47a988bc0dcb3abf90005d73fec46a5ba03972d28febbcf8a4dc3be5e",
    ],
    [FALCON1024_FIXED_PROFILE, "d061537c673d71bbc4e6387daab515507507ab4e1aa8898c9256fabb1bc532d4"],
    [
      FALCON1024_ROTATING_PROFILE,
      "cd02573d8b6e490052cf299ffd7814112e5c82c556c72015d2a5f6863c61dc7b",
    ],
  ] as const)("matches subtensor for profile %i", (profile, digest) => {
    const publicKey = getFalconPublicKey(profile, new Uint8Array(32).fill(7))

    expect(publicKey.length).toBe(getFalconLengths(profile).publicKey)
    expect(hex.encode(sha256(publicKey))).toBe(digest)
  })

  it("rejects a seed that is not 32 bytes", () => {
    expect(() => getFalconPublicKey(FALCON512_FIXED_PROFILE, new Uint8Array(31))).toThrow(
      "32 bytes"
    )
  })
})

describe("digest signatures", () => {
  const seed = new Uint8Array(32).fill(5)
  const digest = new Uint8Array(64).fill(3)
  const randomness = new Uint8Array(32).fill(9)

  it.each([
    FALCON512_FIXED_PROFILE,
    FALCON512_ROTATING_PROFILE,
    FALCON1024_FIXED_PROFILE,
    FALCON1024_ROTATING_PROFILE,
  ] as const)(
    "signs with profile %i a signature that verifies only for its digest and key",
    (profile) => {
      const publicKey = getFalconPublicKey(profile, seed)
      const signature = signFalconDigest(profile, seed, digest, randomness)

      expect(signature.length).toBe(getFalconLengths(profile).signature)
      expect(signFalconDigest(profile, seed, digest, randomness)).toEqual(signature)
      expect(verifyFalconDigest(profile, publicKey, digest, signature)).toBe(true)
      expect(verifyFalconDigest(profile, publicKey, new Uint8Array(64), signature)).toBe(false)
      expect(
        verifyFalconDigest(
          profile,
          getFalconPublicKey(profile, new Uint8Array(32).fill(6)),
          digest,
          signature
        )
      ).toBe(false)
    }
  )

  it("draws a different signature from different randomness", () => {
    const first = signFalconDigest(FALCON512_FIXED_PROFILE, seed, digest, randomness)
    const second = signFalconDigest(FALCON512_FIXED_PROFILE, seed, digest, new Uint8Array(32))

    expect(second).not.toEqual(first)
  })

  it("does not verify inputs of the wrong length", () => {
    const publicKey = getFalconPublicKey(FALCON512_FIXED_PROFILE, seed)
    const signature = signFalconDigest(FALCON512_FIXED_PROFILE, seed, digest, randomness)

    expect(verifyFalconDigest(FALCON1024_FIXED_PROFILE, publicKey, digest, signature)).toBe(false)
    expect(
      verifyFalconDigest(FALCON512_FIXED_PROFILE, publicKey, digest.subarray(1), signature)
    ).toBe(false)
  })
})

describe("profiles", () => {
  it.each<unknown>([263, 262, 0, 5, 10, "7"])(
    "rejects profile %j before calling the backend",
    (profile) => {
      const unsupported = profile as FalconProfile
      const seed = new Uint8Array(32)

      expect(() => getFalconLengths(unsupported)).toThrow("Unsupported Falcon profile")
      expect(() => getFalconPublicKey(unsupported, seed)).toThrow("Unsupported Falcon profile")
      expect(() =>
        signFalconDigest(unsupported, seed, new Uint8Array(64), new Uint8Array(32))
      ).toThrow("Unsupported Falcon profile")
      expect(() =>
        verifyFalconDigest(
          unsupported,
          new Uint8Array(897),
          new Uint8Array(64),
          new Uint8Array(666)
        )
      ).toThrow("Unsupported Falcon profile")
    }
  )
})

describe("secret material", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const captureInstances = () => {
    const instances: WebAssembly.Instance[] = []
    const RealInstance = WebAssembly.Instance
    vi.stubGlobal("WebAssembly", {
      ...WebAssembly,
      Module: WebAssembly.Module,
      Instance: class extends RealInstance {
        constructor(module: WebAssembly.Module) {
          super(module)
          instances.push(this)
        }
      },
    })
    return instances
  }

  const contains = (haystack: Uint8Array, needle: Uint8Array) =>
    Buffer.from(haystack).indexOf(Buffer.from(needle)) !== -1

  it.each([FALCON512_FIXED_PROFILE, FALCON1024_ROTATING_PROFILE] as const)(
    "leaves no byte of profile %i's seed in wasm memory after keygen and signing",
    (profile) => {
      const instances = captureInstances()
      const seed = Uint8Array.from({ length: 32 }, (_, i) => 0xa0 + i)

      getFalconPublicKey(profile, seed)
      signFalconDigest(profile, seed, new Uint8Array(64).fill(3), new Uint8Array(32).fill(9))

      expect(instances).toHaveLength(2)
      for (const instance of instances) {
        const memory = new Uint8Array((instance.exports.memory as WebAssembly.Memory).buffer)
        expect(contains(memory, seed)).toBe(false)
        expect(memory.some((byte) => byte !== 0)).toBe(false)
      }
    }
  )
})
