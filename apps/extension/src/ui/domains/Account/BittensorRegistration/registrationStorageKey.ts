import { Blake2128Concat, Twox128 } from "@polkadot-api/substrate-bindings"
import { mergeUint8, toHex } from "@polkadot-api/utils"
import { decodeSs58Address } from "@talismn/crypto"

const ML_DSA_ACCOUNTS_PREFIX = mergeUint8([
  Twox128(new TextEncoder().encode("HashedAccounts")),
  Twox128(new TextEncoder().encode("MlDsaAccounts")),
])

export const getBittensorPqRegistrationStorageKey = (address: string) => {
  const [accountId] = decodeSs58Address(address)
  return toHex(mergeUint8([ML_DSA_ACCOUNTS_PREFIX, Blake2128Concat(accountId)])) as `0x${string}`
}
