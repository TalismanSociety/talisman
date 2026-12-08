import { readFileSync } from "node:fs"

import { hex } from "@scure/base"
import { describe, expect, it } from "vitest"

import { encodeAddressSs58 } from "../address/encoding/ss58"
import { addressFromMnemonic, deriveKeypair } from "../derivation"
import { entropyToSeed, mnemonicToEntropy } from "../mnemonic"
import {
  BITTENSOR_PQ_CURVE_INFO,
  BITTENSOR_PQ_SCHEMES,
  decodeBittensorPqReceivingAddress,
  decodeReceivingAddress,
  encodeBittensorPqReceivingAddress,
  findFixedBittensorPqKeyIndex,
  getBittensorPqCurveByProfile,
  getBittensorPqHeader,
  getFixedBittensorPqKey,
  getRotatingBittensorPqDescriptor,
  getRotatingBittensorPqKey,
  isBittensorPqSchemeAvailable,
  signBittensorPqTransaction,
  verifyBittensorPqTransaction,
} from "."

import { BITTENSOR_PQ_SIGNERS } from "./signers"

// subtensor_hashed::falcon::proof_len
const PROOF_LENGTHS = { 6: 1669, 7: 1669, 8: 3179, 9: 3179 } as const
type FalconProfile = keyof typeof PROOF_LENGTHS

const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")

type ProofVector = {
  kind: "proof"
  profile: string
  generation: string
  seed: string
  header: string
  payload: string
  randomness: string
  proof: string
  publicKey: string
}

const vectors: Array<ProofVector | { kind: "publicKeyFromSeed" }> = JSON.parse(
  readFileSync(new URL("./__fixtures__/falcon-proof-vectors.json", import.meta.url), "utf8")
)
const proofVectors = vectors.filter((vector): vector is ProofVector => vector.kind === "proof")

const keyFromVector = (vector: ProofVector) => {
  const header = hex.decode(vector.header)
  return {
    profile: Number.parseInt(vector.profile, 16) as FalconProfile,
    generation: new DataView(hex.decode(vector.generation).buffer).getBigUint64(0, true),
    keySeed: hex.decode(vector.seed),
    publicKey: hex.decode(vector.publicKey),
    accountId: header.subarray(0, 32),
    nextCommitment: header.subarray(header.length - 64),
  }
}

const signatureVerifies = (proof: Uint8Array, payload: Uint8Array, publicKey: Uint8Array) => {
  const curve = getBittensorPqCurveByProfile(proof[33] ?? 0)
  if (!curve) throw new Error("Not a quantum-resistant proof")
  const { profile, scheme } = curve
  const headerLength = proof.length - BITTENSOR_PQ_SCHEMES[scheme].signatureLength
  return BITTENSOR_PQ_SIGNERS[scheme].verify({
    profile,
    publicKey,
    transcript: Uint8Array.of(
      ...BITTENSOR_PQ_SCHEMES[scheme].domains.transaction,
      ...proof.subarray(0, headerLength),
      ...payload
    ),
    signature: proof.subarray(headerLength),
  })
}

describe("Falcon transaction proofs", () => {
  it("is available where WebAssembly runs", () => {
    expect(isBittensorPqSchemeAvailable("Falcon-512")).toBe(true)
    expect(isBittensorPqSchemeAvailable("Falcon-1024")).toBe(true)
  })

  it("covers both Falcon degrees in both modes", () => {
    expect(new Set(proofVectors.map((vector) => vector.profile))).toEqual(
      new Set(["06", "07", "08", "09"])
    )
  })

  // test-vectors/falcon: made by subtensor's own Header::sign (see its README)
  it.each(
    proofVectors.map((vector) => [vector.profile, vector.payload.length / 2, vector] as const)
  )("reproduces subtensor's profile %s proof for a %i-byte payload", (_, __, vector) => {
    const key = keyFromVector(vector)
    const payload = hex.decode(vector.payload)

    expect(hex.encode(getBittensorPqHeader(key))).toBe(vector.header)
    const proof = signBittensorPqTransaction(key, payload, hex.decode(vector.randomness))
    expect(hex.encode(proof)).toBe(vector.proof)
    expect(proof.length).toBe(PROOF_LENGTHS[key.profile])
    expect(signatureVerifies(proof, payload, key.publicKey)).toBe(true)
    expect(signatureVerifies(proof, Uint8Array.of(...payload, 0), key.publicKey)).toBe(false)
    expect(verifyBittensorPqTransaction(proof, payload)).toBe(
      getBittensorPqCurveByProfile(key.profile)?.mode === "fixed"
    )
  })
})

describe("Falcon accounts", () => {
  // falcon_recovery_vectors in subtensor 3efc1d78c sdk/bittensor-core/src/keys/falcon.rs
  it.each([
    ["bittensor-falcon512", "5E4K2QqtgunUxVAq6H5aXPeVw3TSmRECei3voYM5zVNbpSYS"],
    ["bittensor-falcon512-rotating", "5DvQ46TL3ozmzCALgWEeZASZMqBs7YD53dRHBB4a5bbzjRSJ"],
    ["bittensor-falcon1024", "5GtkHzJ1aq8hrAzq3baviawc8tr8fPhwCrbdMiyLUo4R8kkG"],
    ["bittensor-falcon1024-rotating", "5DG14D3g6n5gbhBvaUysEASNGzHKRhZc4748BzsvQRbbxcSy"],
  ] as const)(
    "derives Bittensor's %s recovery address from a 24-word phrase",
    async (curve, address) => {
      expect(await addressFromMnemonic(ABANDON_ART, "", curve)).toBe(address)
    }
  )

  it("keeps one rotating account across generations, each key committing to the next", async () => {
    const seed = await entropyToSeed(
      mnemonicToEntropy(ABANDON_ART),
      "bittensor-falcon1024-rotating"
    )
    const master = seed.slice(0, 32)
    const { profile } = BITTENSOR_PQ_CURVE_INFO["bittensor-falcon1024-rotating"]

    const seventh = getRotatingBittensorPqKey(profile, master, 7n)
    const eighth = getRotatingBittensorPqKey(profile, master, 8n)

    expect(eighth.accountId).toEqual(seventh.accountId)
    expect(encodeAddressSs58(seventh.accountId)).toBe(
      "5DG14D3g6n5gbhBvaUysEASNGzHKRhZc4748BzsvQRbbxcSy"
    )
    expect(hex.encode(seventh.nextCommitment)).toBe(
      "9e8c3e68c420d8d70f361bbcf9a268657d7d02ffb036e0799d51afbe61443ca66a477011ef81be6ce2608a779e0567bf9dafca04bbbfdba42d0b3d6aa93e272b"
    )
    const payload = new Uint8Array(200).fill(1)
    const proof = signBittensorPqTransaction(eighth, payload)
    expect(signatureVerifies(proof, payload, eighth.publicKey)).toBe(true)
    expect(verifyBittensorPqTransaction(proof, payload)).toBe(false)
  })

  it.each(["bittensor-falcon512", "bittensor-falcon1024-rotating"] as const)(
    "%s keeps its secret key when the caller wipes a Buffer seed",
    async (curve) => {
      const seed = Buffer.from(await entropyToSeed(mnemonicToEntropy(ABANDON_ART), curve))
      const { secretKey } = deriveKeypair(seed, "", curve)
      const copy = Uint8Array.from(secretKey)

      seed.fill(0)

      expect(secretKey).toEqual(copy)
    }
  )

  it("has no derivation path", async () => {
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), "bittensor-falcon512")

    expect(() => deriveKeypair(seed, "//0", "bittensor-falcon512")).toThrow("derivation path")
  })

  it("round-trips a rotating account's receiving address to its account", () => {
    const { profile } = BITTENSOR_PQ_CURVE_INFO["bittensor-falcon512-rotating"]
    const master = new Uint8Array(32).fill(7)
    const descriptor = getRotatingBittensorPqDescriptor(profile, master)

    const address = encodeBittensorPqReceivingAddress(descriptor)
    const { kind, accountId } = decodeReceivingAddress(address)

    expect(decodeBittensorPqReceivingAddress(address)).toEqual(descriptor)
    expect(kind).toBe("pq")
    expect(accountId).toEqual(getRotatingBittensorPqKey(profile, master, 0n).accountId)
  })

  it("gives a fixed account no receiving address", () => {
    const descriptor = Uint8Array.of(2, 7, ...new Uint8Array(64).fill(1))

    expect(() => encodeBittensorPqReceivingAddress(descriptor)).toThrow()
  })
})

describe.each(["bittensor-mldsa65", "bittensor-falcon512"] as const)(
  "verifying a %s proof, as subtensor does",
  (curve) => {
    const { profile, scheme } = BITTENSOR_PQ_CURVE_INFO[curve]
    const master = new Uint8Array(32).fill(7)
    const key = getFixedBittensorPqKey(
      profile,
      master,
      findFixedBittensorPqKeyIndex(profile, master)
    )
    const payload = Uint8Array.of(1, 2, 3)
    const randomness = new Uint8Array(32)

    const signHeader = (header: Uint8Array) =>
      Uint8Array.of(
        ...header,
        ...BITTENSOR_PQ_SIGNERS[scheme].sign({
          profile,
          keySeed: key.keySeed,
          publicKey: key.publicKey,
          transcript: Uint8Array.of(
            ...BITTENSOR_PQ_SCHEMES[scheme].domains.transaction,
            ...header,
            ...payload
          ),
          randomness,
        })
      )

    it("accepts a valid fixed-key proof", () => {
      expect(verifyBittensorPqTransaction(signBittensorPqTransaction(key, payload), payload)).toBe(
        true
      )
    })

    it("rejects a header version other than 2", () => {
      const header = getBittensorPqHeader(key)
      header[32] = 3

      expect(verifyBittensorPqTransaction(signHeader(header), payload)).toBe(false)
    })

    it("rejects a fixed key at a generation other than 0", () => {
      const proof = signBittensorPqTransaction({ ...key, generation: 1n }, payload, randomness)

      expect(verifyBittensorPqTransaction(proof, payload)).toBe(false)
    })

    it("rejects a fixed key that commits to another next key", () => {
      const proof = signBittensorPqTransaction(
        { ...key, nextCommitment: new Uint8Array(64).fill(1) },
        payload,
        randomness
      )

      expect(verifyBittensorPqTransaction(proof, payload)).toBe(false)
    })

    it("rejects a fixed key claiming another account", () => {
      const proof = signBittensorPqTransaction(
        { ...key, accountId: new Uint8Array(32).fill(9) },
        payload,
        randomness
      )

      expect(verifyBittensorPqTransaction(proof, payload)).toBe(false)
    })
  }
)
