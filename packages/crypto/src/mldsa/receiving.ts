import { blake2b } from "@noble/hashes/blake2.js"
import { base64urlnopad } from "@scure/base"

import { MLDSA_ROTATING_PROFILE } from "./curves"

const PREFIX = "tao_"
const RECEIVING_DOMAIN = new TextEncoder().encode("bittensor/ms/v2/receiving")
const DESCRIPTOR_VERSION = 2
const DESCRIPTOR_LENGTH = 66
const CHECKSUM_LENGTH = 8
const ENCODED_BODY_LENGTH = 99

const checksum = (descriptor: Uint8Array) =>
  blake2b(Uint8Array.from([...RECEIVING_DOMAIN, ...descriptor]), { dkLen: 32 }).subarray(
    0,
    CHECKSUM_LENGTH
  )

const isRotatingMlDsaDescriptor = (descriptor: Uint8Array) =>
  descriptor.length === DESCRIPTOR_LENGTH &&
  descriptor[0] === DESCRIPTOR_VERSION &&
  descriptor[1] === MLDSA_ROTATING_PROFILE &&
  descriptor.subarray(2).some((byte) => byte !== 0)

export const encodeMlDsaReceivingAddress = (descriptor: Uint8Array) => {
  if (!isRotatingMlDsaDescriptor(descriptor))
    throw new Error("Not a rotating quantum-resistant account descriptor")
  return `${PREFIX}${base64urlnopad.encode(Uint8Array.from([...descriptor, ...checksum(descriptor)]))}`
}

export const decodeMlDsaReceivingAddress = (address: string) => {
  if (!address.startsWith(PREFIX)) throw new Error("Not a quantum-resistant receiving address")
  const encoded = address.slice(PREFIX.length)
  if (encoded.length !== ENCODED_BODY_LENGTH)
    throw new Error("Not a quantum-resistant receiving address")

  const body = base64urlnopad.decode(encoded)
  if (base64urlnopad.encode(body) !== encoded)
    throw new Error("Not a quantum-resistant receiving address")
  const descriptor = body.subarray(0, DESCRIPTOR_LENGTH)
  const expectedChecksum = checksum(descriptor)
  if (body.subarray(DESCRIPTOR_LENGTH).some((byte, i) => byte !== expectedChecksum[i]))
    throw new Error("Invalid receiving address checksum")
  if (!isRotatingMlDsaDescriptor(descriptor))
    throw new Error("Not a rotating quantum-resistant account descriptor")

  return Uint8Array.from(descriptor)
}

const HASHED_RECEIVING_DOMAIN = new TextEncoder().encode("bittensor/hashed/v1/receiving")
const HASHED_ACCOUNT_DOMAIN = new TextEncoder().encode("bittensor/hashed/v1/account")
const HASHED_DESCRIPTOR_VERSION = 1
const HASHED_SCHEMES = [1, 3]
const HASHED_DESCRIPTOR_LENGTH = 34
const HASHED_ENCODED_BODY_LENGTH = 56

const hashedChecksum = (descriptor: Uint8Array) =>
  blake2b(Uint8Array.from([...HASHED_RECEIVING_DOMAIN, ...descriptor]), { dkLen: 32 }).subarray(
    0,
    CHECKSUM_LENGTH
  )

const isHashedDescriptor = (descriptor: Uint8Array) =>
  descriptor.length === HASHED_DESCRIPTOR_LENGTH &&
  descriptor[0] === HASHED_DESCRIPTOR_VERSION &&
  HASHED_SCHEMES.includes(descriptor[1] ?? 0) &&
  descriptor.subarray(2).some((byte) => byte !== 0)

export const decodeHashedReceivingAddress = (address: string) => {
  if (!address.startsWith(PREFIX)) throw new Error("Not a hashed receiving address")
  const encoded = address.slice(PREFIX.length)
  if (encoded.length !== HASHED_ENCODED_BODY_LENGTH)
    throw new Error("Not a hashed receiving address")

  const body = base64urlnopad.decode(encoded)
  if (base64urlnopad.encode(body) !== encoded) throw new Error("Not a hashed receiving address")
  const descriptor = body.subarray(0, HASHED_DESCRIPTOR_LENGTH)
  const expectedChecksum = hashedChecksum(descriptor)
  if (body.subarray(HASHED_DESCRIPTOR_LENGTH).some((byte, i) => byte !== expectedChecksum[i]))
    throw new Error("Invalid receiving address checksum")
  if (!isHashedDescriptor(descriptor)) throw new Error("Not a hashed account descriptor")

  return Uint8Array.from(descriptor)
}

export const getHashedAccountId = (descriptor: Uint8Array) =>
  blake2b(Uint8Array.from([...HASHED_ACCOUNT_DOMAIN, ...descriptor]), { dkLen: 32 })

export const isReceivingAddress = (value: string) => value.startsWith(PREFIX)
