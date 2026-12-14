import { hkdf } from "@noble/hashes/hkdf.js"
import { sha512 } from "@noble/hashes/sha2.js"
import { randomBytes } from "@noble/hashes/utils.js"
import { u64 } from "scale-ts"

import { addressFromPublicKey } from "../address"
import type { Keypair } from "../types"
import {
  type BittensorPqKey,
  DESCRIPTOR_VERSION,
  getBittensorPqAccountId,
  getBittensorPqCommitment,
  getBittensorPqDescriptor,
  getBittensorPqHeader,
  getCurveOfProfile,
  getHeaderLength,
  getProofLength,
  getSchemeInfo,
  HEADER_PUBLIC_KEY_OFFSET,
  isLegacyPublicKey,
} from "./accounts"
import { concat } from "./bytes"
import {
  BITTENSOR_PQ_CURVE_INFO,
  type BittensorPqCurve,
  type BittensorPqProfile,
  getBittensorPqCurveByProfile,
} from "./curves"
import { BITTENSOR_PQ_SIGNERS } from "./signers"

const ROLE_TRANSACTION = 0
const FIXED_KEY_SEARCH_LIMIT = 256
const MASTER_LENGTH = 32
const SIGNING_RANDOMNESS_LENGTH = 32
const MAX_PAYLOAD_LENGTH = 16 * 1024 * 1024
const MAX_KEY_INDEX = 2n ** 64n - 1n

const toKeyIndex = (index: number | bigint) => {
  if (typeof index === "number" && !Number.isSafeInteger(index))
    throw new Error("A quantum-resistant key index is a safe integer")
  const keyIndex = BigInt(index)
  if (keyIndex < 0n || keyIndex > MAX_KEY_INDEX)
    throw new Error("A quantum-resistant key index is an unsigned 64-bit integer")
  return keyIndex
}

const getSigner = (profile: number) => BITTENSOR_PQ_SIGNERS[getCurveOfProfile(profile).scheme]

export const deriveBittensorPqKeySeed = (
  master: Uint8Array,
  profile: BittensorPqProfile,
  index: number | bigint
) => {
  if (master.length !== MASTER_LENGTH)
    throw new Error(`A quantum-resistant master seed is ${MASTER_LENGTH} bytes`)
  const info = concat(
    Uint8Array.of(DESCRIPTOR_VERSION, profile, ROLE_TRANSACTION),
    u64.enc(toKeyIndex(index))
  )
  return hkdf(sha512, master, getSchemeInfo(profile).domains.derive, info, 32)
}

const getPublicKeyAt = (
  master: Uint8Array,
  profile: BittensorPqProfile,
  index: number | bigint
) => {
  const keySeed = deriveBittensorPqKeySeed(master, profile, index)
  try {
    return getSigner(profile).publicKeyFromSeed(profile, keySeed)
  } finally {
    keySeed.fill(0)
  }
}

const getCommitmentAt = (master: Uint8Array, profile: BittensorPqProfile, index: number | bigint) =>
  getBittensorPqCommitment(profile, getPublicKeyAt(master, profile, index))

export const findFixedBittensorPqKeyIndex = (profile: BittensorPqProfile, master: Uint8Array) => {
  for (let index = 0; index < FIXED_KEY_SEARCH_LIMIT; index++) {
    const accountId = getBittensorPqAccountId(
      getBittensorPqDescriptor(profile, getCommitmentAt(master, profile, index))
    )
    if (!isLegacyPublicKey(accountId)) return index
  }
  throw new Error("No admissible quantum-resistant key in the derivation range")
}

export const getFixedBittensorPqKey = (
  profile: BittensorPqProfile,
  master: Uint8Array,
  index: number
): BittensorPqKey => {
  const keySeed = deriveBittensorPqKeySeed(master, profile, index)
  const publicKey = getSigner(profile).publicKeyFromSeed(profile, keySeed)
  const commitment = getBittensorPqCommitment(profile, publicKey)
  return {
    profile,
    generation: 0n,
    keySeed,
    publicKey,
    accountId: getBittensorPqAccountId(getBittensorPqDescriptor(profile, commitment)),
    nextCommitment: commitment,
  }
}

export const getRotatingBittensorPqKey = (
  profile: BittensorPqProfile,
  master: Uint8Array,
  generation: bigint
): BittensorPqKey => {
  const nextCommitment = getCommitmentAt(master, profile, generation + 1n)
  const keySeed = deriveBittensorPqKeySeed(master, profile, generation)
  return {
    profile,
    generation,
    keySeed,
    publicKey: getSigner(profile).publicKeyFromSeed(profile, keySeed),
    accountId: getRotatingBittensorPqAccountId(profile, master),
    nextCommitment,
  }
}

export const getRotatingBittensorPqDescriptor = (profile: BittensorPqProfile, master: Uint8Array) =>
  getBittensorPqDescriptor(profile, getCommitmentAt(master, profile, 0n))

export const getRotatingBittensorPqAccountId = (profile: BittensorPqProfile, master: Uint8Array) =>
  getBittensorPqAccountId(getRotatingBittensorPqDescriptor(profile, master))

export const getFixedBittensorPqAccountId = (profile: BittensorPqProfile, master: Uint8Array) => {
  const key = getFixedBittensorPqKey(profile, master, findFixedBittensorPqKeyIndex(profile, master))
  key.keySeed.fill(0)
  return key.accountId
}

export const getBittensorPqAccountIdFromMaster = (curve: BittensorPqCurve, master: Uint8Array) => {
  const { profile, mode } = BITTENSOR_PQ_CURVE_INFO[curve]
  return mode === "fixed"
    ? getFixedBittensorPqAccountId(profile, master)
    : getRotatingBittensorPqAccountId(profile, master)
}

export const deriveBittensorPqKeypair = (
  curve: BittensorPqCurve,
  seed: Uint8Array,
  derivationPath: string
): Keypair => {
  if (derivationPath) throw new Error("Quantum-resistant accounts have no derivation path")
  const master = Uint8Array.from(seed.subarray(0, MASTER_LENGTH))
  const publicKey = getBittensorPqAccountIdFromMaster(curve, master)
  return {
    type: curve,
    secretKey: master,
    publicKey,
    address: addressFromPublicKey(publicKey, "ss58"),
  }
}

/**
 * Signs an extrinsic payload (call ‖ extensions ‖ implicit data, never hashed) and returns the
 * proof that goes in the signer field as `MultiAddress::Raw`.
 */
export const signBittensorPqTransaction = (
  key: BittensorPqKey,
  payload: Uint8Array,
  randomness: Uint8Array = randomBytes(SIGNING_RANDOMNESS_LENGTH)
) => {
  if (payload.length > MAX_PAYLOAD_LENGTH)
    throw new Error("The payload is larger than Bittensor accepts")
  const header = getBittensorPqHeader(key)
  const signature = getSigner(key.profile).sign({
    profile: key.profile,
    keySeed: key.keySeed,
    publicKey: key.publicKey,
    transcript: concat(getSchemeInfo(key.profile).domains.transaction, header, payload),
    randomness,
  })
  return concat(header, signature)
}

const equalBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i])

const getFixedBittensorPqHeader = (profile: BittensorPqProfile, publicKey: Uint8Array) => {
  const commitment = getBittensorPqCommitment(profile, publicKey)
  return getBittensorPqHeader({
    profile,
    generation: 0n,
    publicKey,
    accountId: getBittensorPqAccountId(getBittensorPqDescriptor(profile, commitment)),
    nextCommitment: commitment,
  })
}

export const verifyBittensorPqTransaction = (proof: Uint8Array, payload: Uint8Array) => {
  if (payload.length > MAX_PAYLOAD_LENGTH) return false
  const definition = getBittensorPqCurveByProfile(proof[33] ?? 0)
  if (definition?.mode !== "fixed" || proof.length !== getProofLength(definition.profile))
    return false

  const { profile } = definition
  const { publicKeyLength, domains } = getSchemeInfo(profile)
  const headerLength = getHeaderLength(profile)
  const header = proof.subarray(0, headerLength)
  const publicKey = header.subarray(
    HEADER_PUBLIC_KEY_OFFSET,
    HEADER_PUBLIC_KEY_OFFSET + publicKeyLength
  )
  if (!equalBytes(header, getFixedBittensorPqHeader(profile, publicKey))) return false
  if (isLegacyPublicKey(header.subarray(0, 32))) return false

  return getSigner(profile).verify({
    profile,
    publicKey,
    transcript: concat(domains.transaction, header, payload),
    signature: proof.subarray(headerLength),
  })
}
