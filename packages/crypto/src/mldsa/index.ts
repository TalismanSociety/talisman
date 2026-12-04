import { ed25519, ristretto255 } from "@noble/curves/ed25519.js"
import { equalBytes } from "@noble/curves/utils.js"
import { blake2b } from "@noble/hashes/blake2.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha512 } from "@noble/hashes/sha2.js"
import { shake256 } from "@noble/hashes/sha3.js"
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js"
import { u64 } from "scale-ts"

import { addressFromPublicKey } from "../address"
import { isValidMnemonic } from "../mnemonic"
import type { Keypair } from "../types"
import { MLDSA_FIXED_PROFILE, MLDSA_ROTATING_PROFILE, type MlDsaProfile } from "./curves"
import {
  decodeHashedReceivingAddress,
  decodeMlDsaReceivingAddress,
  getHashedAccountId,
} from "./receiving"

export * from "./curves"
export * from "./receiving"

export const MLDSA_PUBLIC_KEY_LENGTH = 1952
export const MLDSA_SIGNATURE_LENGTH = 3309
export const MLDSA_COMMITMENT_LENGTH = 64
export const MLDSA_HEADER_LENGTH = 2058
export const MLDSA_SIGNER_ADDRESS_LENGTH = MLDSA_HEADER_LENGTH + MLDSA_SIGNATURE_LENGTH

const DESCRIPTOR_VERSION = 2
const MLDSA65_ALGORITHM = 4
const ROLE_TRANSACTION = 0
const FIXED_KEY_SEARCH_LIMIT = 256
const MNEMONIC_WORD_COUNT = 24
const MLDSA_MASTER_LENGTH = 32

const ascii = (text: string) => new TextEncoder().encode(text)
const DOMAIN = {
  derive: ascii("bittensor/ms/v2/derive"),
  key: ascii("bittensor/ms/v2/key"),
  account: ascii("bittensor/ms/v2/account"),
  transaction: ascii("bittensor/ms/v2/transaction"),
  transactionContext: ascii("bittensor/ms/v2/tx"),
}

const concat = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

export const isMlDsaMnemonic = (mnemonic: string) =>
  isValidMnemonic(mnemonic) && mnemonic.trim().split(/\s+/).length === MNEMONIC_WORD_COUNT

export const deriveMlDsaKeySeed = (
  master: Uint8Array,
  profile: MlDsaProfile,
  index: number | bigint
) => {
  if (master.length !== MLDSA_MASTER_LENGTH)
    throw new Error(`A quantum-resistant master seed is ${MLDSA_MASTER_LENGTH} bytes`)
  const info = concat(
    Uint8Array.of(DESCRIPTOR_VERSION, profile, ROLE_TRANSACTION),
    u64.enc(BigInt(index))
  )
  return hkdf(sha512, master, DOMAIN.derive, info, 32)
}

export const getMlDsaCommitment = (publicKey: Uint8Array) =>
  shake256(concat(DOMAIN.key, Uint8Array.of(DESCRIPTOR_VERSION, MLDSA65_ALGORITHM), publicKey), {
    dkLen: MLDSA_COMMITMENT_LENGTH,
  })

export const getMlDsaDescriptor = (profile: MlDsaProfile, initialCommitment: Uint8Array) =>
  concat(Uint8Array.of(DESCRIPTOR_VERSION, profile), initialCommitment)

export const getMlDsaAccountId = (descriptor: Uint8Array) =>
  blake2b(concat(DOMAIN.account, descriptor), { dkLen: 32 })

const decodesAsPoint = (decode: () => unknown) => {
  try {
    decode()
    return true
  } catch {
    return false
  }
}

const isLegacyPublicKey = (accountId: Uint8Array) =>
  decodesAsPoint(() => ed25519.Point.fromBytes(accountId, true)) ||
  decodesAsPoint(() => ristretto255.Point.fromBytes(accountId))

export type MlDsaKey = {
  profile: MlDsaProfile
  generation: bigint
  keySeed: Uint8Array
  publicKey: Uint8Array
  accountId: Uint8Array
  nextCommitment: Uint8Array
}

export const findFixedMlDsaKeyIndex = (master: Uint8Array) => {
  for (let index = 0; index < FIXED_KEY_SEARCH_LIMIT; index++) {
    const keySeed = deriveMlDsaKeySeed(master, MLDSA_FIXED_PROFILE, index)
    const { publicKey, secretKey } = ml_dsa65.keygen(keySeed)
    keySeed.fill(0)
    secretKey.fill(0)
    const accountId = getMlDsaAccountId(
      getMlDsaDescriptor(MLDSA_FIXED_PROFILE, getMlDsaCommitment(publicKey))
    )
    if (!isLegacyPublicKey(accountId)) return index
  }
  throw new Error("No admissible quantum-resistant key in the derivation range")
}

export const getFixedMlDsaKey = (master: Uint8Array, index: number): MlDsaKey => {
  const keySeed = deriveMlDsaKeySeed(master, MLDSA_FIXED_PROFILE, index)
  const { publicKey, secretKey } = ml_dsa65.keygen(keySeed)
  secretKey.fill(0)
  const commitment = getMlDsaCommitment(publicKey)
  return {
    profile: MLDSA_FIXED_PROFILE,
    generation: 0n,
    keySeed,
    publicKey,
    accountId: getMlDsaAccountId(getMlDsaDescriptor(MLDSA_FIXED_PROFILE, commitment)),
    nextCommitment: commitment,
  }
}

export const getRotatingMlDsaKey = (master: Uint8Array, generation: bigint): MlDsaKey => {
  const keySeed = deriveMlDsaKeySeed(master, MLDSA_ROTATING_PROFILE, generation)
  const { publicKey, secretKey } = ml_dsa65.keygen(keySeed)
  secretKey.fill(0)
  return {
    profile: MLDSA_ROTATING_PROFILE,
    generation,
    keySeed,
    publicKey,
    accountId: getMlDsaAccountId(getRotatingMlDsaDescriptor(master)),
    nextCommitment: getRotatingMlDsaCommitment(master, generation + 1n),
  }
}

const getRotatingMlDsaCommitment = (master: Uint8Array, generation: bigint) => {
  const keySeed = deriveMlDsaKeySeed(master, MLDSA_ROTATING_PROFILE, generation)
  const { publicKey, secretKey } = ml_dsa65.keygen(keySeed)
  keySeed.fill(0)
  secretKey.fill(0)
  return getMlDsaCommitment(publicKey)
}

const HASHED_RECEIVING_ADDRESS_LENGTH = 60

export type ReceivingAddress = {
  kind: "hashed" | "mldsa"
  descriptor: Uint8Array
  accountId: Uint8Array
}

export const decodeReceivingAddress = (address: string): ReceivingAddress => {
  if (address.length === HASHED_RECEIVING_ADDRESS_LENGTH) {
    const descriptor = decodeHashedReceivingAddress(address)
    return { kind: "hashed", descriptor, accountId: getHashedAccountId(descriptor) }
  }
  const descriptor = decodeMlDsaReceivingAddress(address)
  return { kind: "mldsa", descriptor, accountId: getMlDsaAccountId(descriptor) }
}

export const getRotatingMlDsaDescriptor = (master: Uint8Array) =>
  getMlDsaDescriptor(MLDSA_ROTATING_PROFILE, getRotatingMlDsaCommitment(master, 0n))

export const getRotatingMlDsaAccountId = (master: Uint8Array) =>
  getMlDsaAccountId(getRotatingMlDsaDescriptor(master))

export const deriveRotatingMlDsaKeypair = (seed: Uint8Array, derivationPath: string): Keypair => {
  if (derivationPath) throw new Error("Quantum-resistant accounts have no derivation path")
  const master = seed.slice(0, 32)
  const publicKey = getRotatingMlDsaAccountId(master)
  return {
    type: "bittensor-mldsa65-rotating",
    secretKey: master,
    publicKey,
    address: addressFromPublicKey(publicKey, "ss58"),
  }
}

export const getMlDsaHeader = (key: Omit<MlDsaKey, "keySeed">) =>
  concat(
    key.accountId,
    Uint8Array.of(DESCRIPTOR_VERSION, key.profile),
    u64.enc(key.generation),
    key.publicKey,
    key.nextCommitment
  )

/**
 * Signs an extrinsic payload (call ‖ extensions ‖ implicit data, never hashed) and returns the
 * 5,367-byte proof that goes in the signer field as `MultiAddress::Raw`.
 */
export const signMlDsaTransaction = (key: MlDsaKey, payload: Uint8Array) => {
  const header = getMlDsaHeader(key)
  const { secretKey } = ml_dsa65.keygen(key.keySeed)
  try {
    const signature = ml_dsa65.sign(concat(DOMAIN.transaction, header, payload), secretKey, {
      context: DOMAIN.transactionContext,
    })
    return concat(header, signature)
  } finally {
    secretKey.fill(0)
  }
}

const getFixedMlDsaHeader = (publicKey: Uint8Array) => {
  const commitment = getMlDsaCommitment(publicKey)
  return getMlDsaHeader({
    profile: MLDSA_FIXED_PROFILE,
    generation: 0n,
    publicKey,
    accountId: getMlDsaAccountId(getMlDsaDescriptor(MLDSA_FIXED_PROFILE, commitment)),
    nextCommitment: commitment,
  })
}

export const verifyMlDsaTransaction = (proof: Uint8Array, payload: Uint8Array) => {
  if (proof.length !== MLDSA_SIGNER_ADDRESS_LENGTH) return false
  const header = proof.subarray(0, MLDSA_HEADER_LENGTH)
  const accountId = header.subarray(0, 32)
  const [version, profile] = header.subarray(32, 34)
  const publicKey = header.subarray(42, 42 + MLDSA_PUBLIC_KEY_LENGTH)
  if (version !== DESCRIPTOR_VERSION) return false
  if (profile !== MLDSA_FIXED_PROFILE && profile !== MLDSA_ROTATING_PROFILE) return false
  if (profile === MLDSA_FIXED_PROFILE) {
    if (!equalBytes(header, getFixedMlDsaHeader(publicKey))) return false
    if (isLegacyPublicKey(accountId)) return false
  }
  return ml_dsa65.verify(
    proof.subarray(MLDSA_HEADER_LENGTH),
    concat(DOMAIN.transaction, header, payload),
    publicKey,
    { context: DOMAIN.transactionContext }
  )
}

export const deriveFixedMlDsaKeypair = (seed: Uint8Array, derivationPath: string): Keypair => {
  if (derivationPath) throw new Error("Quantum-resistant accounts have no derivation path")
  const master = Uint8Array.from(seed.subarray(0, 32))
  const publicKey = getFixedMlDsaAccountId(master)
  return {
    type: "bittensor-mldsa65",
    secretKey: master,
    publicKey,
    address: addressFromPublicKey(publicKey, "ss58"),
  }
}

export const getFixedMlDsaAccountId = (master: Uint8Array) => {
  const key = getFixedMlDsaKey(master, findFixedMlDsaKeyIndex(master))
  key.keySeed.fill(0)
  return key.accountId
}
