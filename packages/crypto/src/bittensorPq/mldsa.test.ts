import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js"
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js"
import { hex } from "@scure/base"
import { describe, expect, it } from "vitest"

import { encodeAddressSs58 } from "../address/encoding/ss58"
import { addressFromMnemonic, deriveKeypair } from "../derivation"
import { entropyToSeed, mnemonicToEntropy } from "../mnemonic"
import {
  type BittensorPqKey,
  decodeBittensorPqReceivingAddress,
  decodeReceivingAddress,
  deriveBittensorPqKeySeed,
  encodeBittensorPqReceivingAddress,
  findFixedBittensorPqKeyIndex,
  getBittensorPqCommitment,
  getBittensorPqDescriptor,
  getFixedBittensorPqAccountId,
  getFixedBittensorPqKey,
  getRotatingBittensorPqAccountId,
  getRotatingBittensorPqDescriptor,
  getRotatingBittensorPqKey,
  isBittensorPqMnemonic,
  signBittensorPqTransaction,
  verifyBittensorPqTransaction,
} from "."

const MLDSA_FIXED_PROFILE = 5
const MLDSA_ROTATING_PROFILE = 4
const MLDSA_SIGNER_ADDRESS_LENGTH = 5367
const MLDSA_HEADER_LENGTH = 2058
const MLDSA_PUBLIC_KEY_LENGTH = 1952
const MLDSA_COMMITMENT_LENGTH = 64

// Vectors from Bittensor's reference implementation (subtensor v498):
// sdk/bittensor-core/src/keys/mldsa.rs and docs/design/ml-dsa-accounts-spec.md
const REFERENCE_MASTER = new Uint8Array(32).fill(7)
const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const CURVE = "bittensor-mldsa65"
const ROTATING_CURVE = "bittensor-mldsa65-rotating"
const ABANDON_ABOUT = [...Array(11).fill("abandon"), "about"].join(" ")

it.each([CURVE, ROTATING_CURVE] as const)(
  "%s keeps its secret key when the caller wipes a Buffer seed",
  async (curve) => {
    const seed = Buffer.from(await entropyToSeed(mnemonicToEntropy(ABANDON_ART), curve))
    const { secretKey } = deriveKeypair(seed, "", curve)
    const copy = Uint8Array.from(secretKey)

    seed.fill(0)

    expect(secretKey).toEqual(copy)
  }
)

describe("fixed ML-DSA-65 accounts", () => {
  it("derives key seeds with the reference HKDF", () => {
    expect(hex.encode(deriveBittensorPqKeySeed(REFERENCE_MASTER, MLDSA_FIXED_PROFILE, 0))).toBe(
      "753832bab3583b97195c3878523e70d03a5695675a62c6527a004ef1957cb736"
    )
  })

  it("derives the reference account, skipping keys whose account id is a curve point", () => {
    const index = findFixedBittensorPqKeyIndex(MLDSA_FIXED_PROFILE, REFERENCE_MASTER)
    const key = getFixedBittensorPqKey(MLDSA_FIXED_PROFILE, REFERENCE_MASTER, index)

    expect(index).toBe(3)
    expect(hex.encode(key.accountId)).toBe(
      "aa4018475de4922453c911cc9b469f6c5b0c85135e77a3db98d8f6fe325064ef"
    )
    expect(hex.encode(getBittensorPqDescriptor(key.profile, key.nextCommitment))).toBe(
      "020553f8916ec9b0b73b929d66357198a2ca70b33070e3b740e00c35cfb310c1c03e7c6ec79aaa8fad9714f94504759de1bbe3bf504f81725e0c348466b05996f49b"
    )
    expect(encodeAddressSs58(key.accountId)).toBe(
      "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d"
    )
  })

  it("takes the master from the first half of the BIP39 seed, passphrase included", async () => {
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), CURVE, "TREZOR")
    const { secretKey } = deriveKeypair(seed, "", CURVE)

    expect(hex.encode(secretKey)).toBe(
      "bda85446c68413707090a52022edd26a1c9462295029f2e60cd7c4f2bbd30971"
    )
  })

  it("derives one account per phrase, with no derivation path", async () => {
    const address = await addressFromMnemonic(ABANDON_ART, "", CURVE)
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), CURVE)

    expect(deriveKeypair(seed, "", CURVE).address).toBe(address)
    expect(() => deriveKeypair(seed, "//0", CURVE)).toThrow("derivation path")
  })

  it("rejects a master seed that is not 32 bytes", () => {
    for (const length of [0, 16, 64])
      expect(() =>
        getFixedBittensorPqAccountId(MLDSA_FIXED_PROFILE, new Uint8Array(length))
      ).toThrow("32 bytes")
  })

  it.each<[string, number | bigint]>([
    ["2^64", 2n ** 64n],
    ["a negative index", -1],
    ["an unsafe integer", 2 ** 53],
  ])("refuses a key index of %s, which would reuse another key", (_, index) => {
    expect(() => deriveBittensorPqKeySeed(REFERENCE_MASTER, MLDSA_FIXED_PROFILE, index)).toThrow(
      "key index"
    )
  })

  it("signs a payload of up to 16 MiB, the most Bittensor accepts", () => {
    const key = getFixedBittensorPqKey(MLDSA_FIXED_PROFILE, REFERENCE_MASTER, 3)
    const largest = new Uint8Array(16 * 1024 * 1024)

    expect(verifyBittensorPqTransaction(signBittensorPqTransaction(key, largest), largest)).toBe(
      true
    )
    expect(() => signBittensorPqTransaction(key, new Uint8Array(largest.length + 1))).toThrow(
      "larger than Bittensor accepts"
    )
  })

  it("accepts 24-word phrases only", async () => {
    expect(isBittensorPqMnemonic(ABANDON_ART)).toBe(true)
    expect(isBittensorPqMnemonic(ABANDON_ABOUT)).toBe(false)
    await expect(addressFromMnemonic(ABANDON_ABOUT, "", CURVE)).rejects.toThrow("24-word")
  })

  it("signs a payload into a proof that verifies only for that payload", () => {
    const key = getFixedBittensorPqKey(MLDSA_FIXED_PROFILE, REFERENCE_MASTER, 3)
    const payload = new Uint8Array(300).fill(1)

    const proof = signBittensorPqTransaction(key, payload)

    expect(proof.length).toBe(MLDSA_SIGNER_ADDRESS_LENGTH)
    expect(proof.subarray(0, 32)).toEqual(key.accountId)
    expect(verifyBittensorPqTransaction(proof, payload)).toBe(true)
    expect(verifyBittensorPqTransaction(proof, new Uint8Array(300))).toBe(false)
  })

  it.each<[string, Partial<BittensorPqKey>]>([
    [
      "another account id",
      {
        accountId: getFixedBittensorPqAccountId(MLDSA_FIXED_PROFILE, new Uint8Array(32).fill(8)),
      },
    ],
    ["a later generation", { generation: 1n }],
  ])("rejects a proof whose header claims %s", (_, claim) => {
    const key = getFixedBittensorPqKey(MLDSA_FIXED_PROFILE, REFERENCE_MASTER, 3)
    const payload = new Uint8Array(300).fill(1)

    const proof = signBittensorPqTransaction({ ...key, ...claim }, payload)

    expect(verifyBittensorPqTransaction(proof, payload)).toBe(false)
  })

  it.each([0, 1, 2])(
    "rejects a proof from skipped key %i, whose account id is a curve point",
    (index) => {
      const key = getFixedBittensorPqKey(MLDSA_FIXED_PROFILE, REFERENCE_MASTER, index)
      const payload = new Uint8Array(300).fill(1)

      const proof = signBittensorPqTransaction(key, payload)

      expect(verifyBittensorPqTransaction(proof, payload)).toBe(false)
    }
  )
})

describe("rotating ML-DSA-65 accounts", () => {
  it("derives each generation's key seed with the reference HKDF", () => {
    expect(hex.encode(deriveBittensorPqKeySeed(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE, 0))).toBe(
      "ee5932d8d7f72ace8a35e6a7adaf0ddc3f247fb361e4a5002653af9fbc30675d"
    )
    expect(
      hex.encode(deriveBittensorPqKeySeed(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE, 41n))
    ).toBe("226f863895c02488668a98d3bddf3796368b9616de8cea8143c65a9ee92ca379")
  })

  it("keeps one account across generations, each key committing to the next", () => {
    const first = getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 0n)
    const second = getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 1n)

    expect(second.accountId).toEqual(first.accountId)
    expect(second.publicKey).not.toEqual(first.publicKey)
    expect(first.nextCommitment).toEqual(
      getBittensorPqCommitment(MLDSA_ROTATING_PROFILE, second.publicKey)
    )
    expect(getRotatingBittensorPqDescriptor(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER)).toEqual(
      getBittensorPqDescriptor(
        MLDSA_ROTATING_PROFILE,
        getBittensorPqCommitment(MLDSA_ROTATING_PROFILE, first.publicKey)
      )
    )
  })

  it("refuses the last generation, whose successor would not fit", () => {
    expect(() =>
      getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 2n ** 64n - 1n)
    ).toThrow("key index")
  })

  it("gives the same phrase a different address than its standard account", async () => {
    expect(await addressFromMnemonic(ABANDON_ART, "", ROTATING_CURVE)).not.toBe(
      await addressFromMnemonic(ABANDON_ART, "", CURVE)
    )
  })

  it("signs with the key the previous generation committed to, committing to the next", () => {
    const key = getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 41n)
    const payload = new Uint8Array(300).fill(1)

    const proof = signBittensorPqTransaction(key, payload)
    const header = proof.subarray(0, MLDSA_HEADER_LENGTH)
    const publicKey = header.subarray(42, 42 + MLDSA_PUBLIC_KEY_LENGTH)
    const verifies = (signed: Uint8Array) =>
      ml_dsa65.verify(
        proof.subarray(MLDSA_HEADER_LENGTH),
        concatBytes(utf8ToBytes("bittensor/ms/v2/transaction"), header, signed),
        publicKey,
        { context: utf8ToBytes("bittensor/ms/v2/tx") }
      )

    expect(getBittensorPqCommitment(MLDSA_ROTATING_PROFILE, publicKey)).toEqual(
      getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 40n).nextCommitment
    )
    expect(header.subarray(-MLDSA_COMMITMENT_LENGTH)).toEqual(
      getBittensorPqCommitment(
        MLDSA_ROTATING_PROFILE,
        getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 42n).publicKey
      )
    )
    expect(verifies(payload)).toBe(true)
    expect(verifies(new Uint8Array(300))).toBe(false)
  })

  it("is refused by verifyBittensorPqTransaction, which checks standard accounts only", () => {
    const key = getRotatingBittensorPqKey(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER, 41n)
    const payload = new Uint8Array(300).fill(1)

    expect(verifyBittensorPqTransaction(signBittensorPqTransaction(key, payload), payload)).toBe(
      false
    )
  })

  it("round-trips its receiving address, and rejects a damaged one", () => {
    const descriptor = getRotatingBittensorPqDescriptor(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER)
    const address = encodeBittensorPqReceivingAddress(descriptor)

    // checked against Python's hashlib.blake2b and base64.urlsafe_b64encode
    expect(address).toBe(
      "tao_AgSeNH6Y7IkHzkYGHXi0UPxzOp04v6qqEWkevEj0_ErpBpOdYqTiKb9wNNCaY4eBvXK8fkJ9ZsU-pHRMvQ7uOp4PyrkSfv1Nor8"
    )
    expect(decodeBittensorPqReceivingAddress(address)).toEqual(descriptor)
    const damaged = `${address.slice(0, 50)}${address[50] === "A" ? "B" : "A"}${address.slice(51)}`
    expect(() => decodeBittensorPqReceivingAddress(damaged)).toThrow()
    expect(() =>
      encodeBittensorPqReceivingAddress(
        getBittensorPqDescriptor(MLDSA_FIXED_PROFILE, descriptor.subarray(2))
      )
    ).toThrow()
  })
})

describe("receiving addresses", () => {
  // subtensor v498 sdk/bittensor-core/src/keys/receiving.rs, fixed_vector_matches_independent_blake2b_and_base64_implementation
  const HASHED_ADDRESS = "tao_AQEHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2_GKIFP7N0l"

  it("decodes a hashed account's address to its descriptor and account", () => {
    const { kind, descriptor, accountId } = decodeReceivingAddress(HASHED_ADDRESS)

    expect(kind).toBe("hashed")
    expect(descriptor).toEqual(Uint8Array.from([1, 1, ...new Array(32).fill(7)]))
    // checked against Python's hashlib.blake2b
    expect(hex.encode(accountId)).toBe(
      "f62033bc328d3b69d96c86c70c5f8bde9ca1d14d83787c5fb3fb7276b7121ea3"
    )
  })

  it("decodes a rotating quantum-resistant account's address to its account", () => {
    const address = encodeBittensorPqReceivingAddress(
      getRotatingBittensorPqDescriptor(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER)
    )

    const { kind, accountId } = decodeReceivingAddress(address)

    expect(kind).toBe("pq")
    expect(accountId).toEqual(
      getRotatingBittensorPqAccountId(MLDSA_ROTATING_PROFILE, REFERENCE_MASTER)
    )
  })

  it("rejects a damaged hashed address", () => {
    const damaged = `${HASHED_ADDRESS.slice(0, 30)}${HASHED_ADDRESS[30] === "A" ? "B" : "A"}${HASHED_ADDRESS.slice(31)}`

    expect(() => decodeReceivingAddress(damaged)).toThrow()
    expect(() => decodeReceivingAddress("tao_short")).toThrow()
  })
})
