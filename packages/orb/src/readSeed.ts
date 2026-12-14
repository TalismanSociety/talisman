import { blake2b } from "@noble/hashes/blake2.js"
import { keccak_256 } from "@noble/hashes/sha3.js"
import { bytesToHex } from "@noble/hashes/utils.js"
import { base58 } from "@scure/base"

import type { TalismanOrbLogo } from "./logos"

type OrbSeed = { address: string; logo: TalismanOrbLogo | null }

const SS58_PREFIX_SALT = new TextEncoder().encode("SS58PRE")
const SS58_CHECKSUM_LENGTH = 2
const SS58_ADDRESS_LENGTHS = [35, 36, 37]
const GENERIC_SS58_PREFIX = 42

const ss58Checksum = (body: Uint8Array) =>
  blake2b(Uint8Array.of(...SS58_PREFIX_SALT, ...body), { dkLen: 64 }).subarray(
    0,
    SS58_CHECKSUM_LENGTH
  )

const decodeBase58 = (text: string) => {
  try {
    return base58.decode(text)
  } catch {
    return null
  }
}

const ss58AccountId = (bytes: Uint8Array) => {
  if (!SS58_ADDRESS_LENGTHS.includes(bytes.length)) return null

  const body = bytes.subarray(0, -SS58_CHECKSUM_LENGTH)
  const [check1, check2] = ss58Checksum(body)
  if (bytes.at(-2) !== check1 || bytes.at(-1) !== check2) return null

  const prefixLength = bytes[0]! & 0b0100_0000 ? 2 : 1
  const publicKey = body.subarray(prefixLength)
  if (publicKey.length === 32) return publicKey
  if (publicKey.length === 33) return blake2b(publicKey, { dkLen: 32 })
  return null
}

const encodeGenericSs58 = (accountId: Uint8Array) => {
  const body = Uint8Array.of(GENERIC_SS58_PREFIX, ...accountId)
  return base58.encode(Uint8Array.of(...body, ...ss58Checksum(body)))
}

const checksumEthereumAddress = (address: string) => {
  const hex = address.slice(2).toLowerCase()
  const hash = bytesToHex(keccak_256(new TextEncoder().encode(hex)))
  const checksummed = [...hex]
    .map((char, i) => (Number.parseInt(hash[i]!, 16) >= 8 ? char.toUpperCase() : char))
    .join("")
  return `0x${checksummed}`
}

export const readSeed = (seed: string): OrbSeed => {
  if (/^0x[a-fA-F0-9]{40}$/.test(seed))
    return { address: checksumEthereumAddress(seed), logo: "ethereum" }

  const bytes = decodeBase58(seed)
  const accountId = bytes && ss58AccountId(bytes)
  if (accountId) return { address: encodeGenericSs58(accountId), logo: "polkadot" }
  if (bytes?.length === 32) return { address: seed, logo: "solana" }

  return { address: seed, logo: null }
}
