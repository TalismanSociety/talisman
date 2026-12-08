import { ed25519, ristretto255 } from "@noble/curves/ed25519.js"
import { blake2b } from "@noble/hashes/blake2.js"
import { shake256 } from "@noble/hashes/sha3.js"
import { u64 } from "scale-ts"

import { isValidMnemonic } from "../mnemonic"
import { concat } from "./bytes"
import {
  BITTENSOR_PQ_SCHEMES,
  type BittensorPqProfile,
  getBittensorPqCurveByProfile,
} from "./curves"
import {
  decodeBittensorPqReceivingAddress,
  decodeHashedReceivingAddress,
  getHashedAccountId,
} from "./receiving"

export const BITTENSOR_PQ_COMMITMENT_LENGTH = 64
export const DESCRIPTOR_VERSION = 2
export const HEADER_PUBLIC_KEY_OFFSET = 42

const MNEMONIC_WORD_COUNT = 24

export const getCurveOfProfile = (profile: number) => {
  const definition = getBittensorPqCurveByProfile(profile)
  if (!definition) throw new Error(`Unsupported quantum-resistant profile ${profile}`)
  return definition
}

export const getSchemeInfo = (profile: number) =>
  BITTENSOR_PQ_SCHEMES[getCurveOfProfile(profile).scheme]

export const getHeaderLength = (profile: BittensorPqProfile) =>
  HEADER_PUBLIC_KEY_OFFSET + getSchemeInfo(profile).publicKeyLength + BITTENSOR_PQ_COMMITMENT_LENGTH

export const getProofLength = (profile: BittensorPqProfile) =>
  getHeaderLength(profile) + getSchemeInfo(profile).signatureLength

export const isBittensorPqMnemonic = (mnemonic: string) =>
  isValidMnemonic(mnemonic) && mnemonic.trim().split(/\s+/).length === MNEMONIC_WORD_COUNT

export const getBittensorPqCommitment = (profile: BittensorPqProfile, publicKey: Uint8Array) => {
  const scheme = getSchemeInfo(profile)
  return shake256(
    concat(
      scheme.domains.key,
      Uint8Array.of(DESCRIPTOR_VERSION, scheme.commitmentAlgorithm(profile)),
      publicKey
    ),
    { dkLen: BITTENSOR_PQ_COMMITMENT_LENGTH }
  )
}

export const getBittensorPqDescriptor = (
  profile: BittensorPqProfile,
  initialCommitment: Uint8Array
) => concat(Uint8Array.of(DESCRIPTOR_VERSION, profile), initialCommitment)

export const getBittensorPqAccountId = (descriptor: Uint8Array) =>
  blake2b(concat(getSchemeInfo(descriptor[1] ?? 0).domains.account, descriptor), { dkLen: 32 })

const decodesAsPoint = (decode: () => unknown) => {
  try {
    decode()
    return true
  } catch {
    return false
  }
}

export const isLegacyPublicKey = (accountId: Uint8Array) =>
  decodesAsPoint(() => ed25519.Point.fromBytes(accountId, true)) ||
  decodesAsPoint(() => ristretto255.Point.fromBytes(accountId))

export type BittensorPqKey = {
  profile: BittensorPqProfile
  generation: bigint
  keySeed: Uint8Array
  publicKey: Uint8Array
  accountId: Uint8Array
  nextCommitment: Uint8Array
}

export const getBittensorPqHeader = (key: Omit<BittensorPqKey, "keySeed">) =>
  concat(
    key.accountId,
    Uint8Array.of(DESCRIPTOR_VERSION, key.profile),
    u64.enc(key.generation),
    key.publicKey,
    key.nextCommitment
  )

const HASHED_RECEIVING_ADDRESS_LENGTH = 60

export type ReceivingAddress = {
  kind: "hashed" | "pq"
  descriptor: Uint8Array
  accountId: Uint8Array
}

export const decodeReceivingAddress = (address: string): ReceivingAddress => {
  if (address.length === HASHED_RECEIVING_ADDRESS_LENGTH) {
    const descriptor = decodeHashedReceivingAddress(address)
    return { kind: "hashed", descriptor, accountId: getHashedAccountId(descriptor) }
  }
  const descriptor = decodeBittensorPqReceivingAddress(address)
  return { kind: "pq", descriptor, accountId: getBittensorPqAccountId(descriptor) }
}
