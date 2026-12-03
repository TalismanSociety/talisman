import { Twox128 } from "@polkadot-api/substrate-bindings"
import type { KeypairCurve } from "@talismn/crypto"
import type { SignerPayloadJSON } from "@talismn/sapi"
import { assert, u8aConcat, u8aToHex } from "@talismn/util"

import { chainConnectorDot } from "../../rpcs/chain-connector-dot"
import { chaindataProvider } from "../../rpcs/chaindata"
import { getMetadataDef } from "../metadata/getMetadataDef"
import { getMetadataRpcFromDef } from "../metadata/helpers"
import { assemblePjsTransaction, type SignPjsPayloadResult, signPjsPayload } from "./signPjsPayload"

export type { SignPjsPayloadResult } from "./signPjsPayload"

/** the wallet's cached metadata for the runtime the payload names */
export const getPayloadMetadataRpc = async (payload: SignerPayloadJSON) => {
  const metadataDef = await getMetadataDef(payload.genesisHash, parseInt(payload.specVersion, 16))
  const metadataRpc = getMetadataRpcFromDef(metadataDef)
  assert(metadataRpc, `Unable to find metadata for chain ${payload.genesisHash}`)
  return metadataRpc
}

/**
 * Assembles a signed extrinsic from a payload and a ready-made (prefixed) signature,
 * using the wallet's cached metadata for the target chain.
 */
export const assembleSubstrateTransaction = async (
  payload: SignerPayloadJSON,
  signature: Uint8Array | `0x${string}`
) => {
  const metadataRpc = await getPayloadMetadataRpc(payload)

  return assemblePjsTransaction(metadataRpc, payload, signature)
}

/**
 * Signs a `SignerPayloadJSON` using the wallet's cached metadata for the target chain.
 * See `signPjsPayload` for the underlying implementation.
 */
export const signSubstratePayload = async (
  payload: SignerPayloadJSON,
  secretKey: Uint8Array,
  curve: KeypairCurve,
  options?: {
    /** chaindata override forcing the signature type prefix on/off (LAOS signing quirk) */
    hasExtrinsicSignatureTypePrefix?: boolean
  }
): Promise<SignPjsPayloadResult> => {
  const metadataRpc = await getPayloadMetadataRpc(payload)
  if (curve === "bittensor-mldsa65") await assertHashedAccountsEnabled(payload)

  return signPjsPayload(metadataRpc, payload, secretKey, curve, options)
}

const HASHED_ACCOUNTS_ENABLED_KEY = u8aToHex(
  u8aConcat(
    Twox128(new TextEncoder().encode("AdminUtils")),
    Twox128(new TextEncoder().encode("HashedAccountsEnabled"))
  )
)
const SCALE_TRUE = "0x01"

const assertHashedAccountsEnabled = async (payload: SignerPayloadJSON) => {
  const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
  assert(chain, `Chain not found for genesis hash ${payload.genesisHash}`)

  const enabled = await chainConnectorDot.send<string | null>(
    chain.id,
    "state_getStorage",
    [HASHED_ACCOUNTS_ENABLED_KEY],
    false
  )
  assert(enabled === SCALE_TRUE, "Quantum-resistant accounts are switched off on this network")
}
