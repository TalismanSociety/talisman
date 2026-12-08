import { detectAddressEncoding } from "../address"
import type { AccountPlatform, AddressEncoding, KeypairCurve } from "../types"

export const getAccountPlatformFromCurve = (curve: KeypairCurve): AccountPlatform => {
  switch (curve) {
    case "sr25519":
    case "ed25519":
    case "ecdsa":
    case "bittensor-mldsa65":
    case "bittensor-mldsa65-rotating":
    case "bittensor-falcon512":
    case "bittensor-falcon512-rotating":
    case "bittensor-falcon1024":
    case "bittensor-falcon1024-rotating":
      return "polkadot"
    case "ethereum":
      return "ethereum"
    case "bitcoin-ecdsa":
    case "bitcoin-ed25519":
      return "bitcoin"
    case "solana":
      return "solana"
  }
}

export const getAccountPlatformFromEncoding = (encoding: AddressEncoding): AccountPlatform => {
  switch (encoding) {
    case "ss58":
      return "polkadot"
    case "ethereum":
      return "ethereum"
    case "bech32m":
    case "bech32":
    case "base58check":
      return "bitcoin"
    case "base58solana":
      return "solana"
  }
}

export const getAccountPlatformFromAddress = (address: string): AccountPlatform => {
  const encoding = detectAddressEncoding(address)
  return getAccountPlatformFromEncoding(encoding)
}
