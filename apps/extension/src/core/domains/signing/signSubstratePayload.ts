import { Twox128 } from "@polkadot-api/substrate-bindings"
import { getMlDsaCurveProfile, type KeypairCurve, MLDSA_ROTATING_PROFILE } from "@talismn/crypto"
import type { SignerPayloadJSON } from "@talismn/sapi"
import { assert, type HexString, u8aConcat, u8aToHex } from "@talismn/util"

import { chainConnectorDot } from "../../rpcs/chain-connector-dot"
import { chaindataProvider } from "../../rpcs/chaindata"
import { getMetadataDef } from "../metadata/getMetadataDef"
import { getMetadataRpcFromDef } from "../metadata/helpers"
import {
  assemblePjsTransaction,
  getParsedMetadata,
  type SignPjsPayloadResult,
  signPjsPayload,
} from "./signPjsPayload"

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
    /** a MEV Shield inner transaction runs right after its carrier, which takes the generation before it */
    isShieldedInner?: boolean
  }
): Promise<SignPjsPayloadResult> => {
  const metadataRpc = await getPayloadMetadataRpc(payload)
  const mlDsaProfile = getMlDsaCurveProfile(curve)
  if (mlDsaProfile === null) return signPjsPayload(metadataRpc, payload, secretKey, curve, options)

  const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
  assert(chain, `Chain not found for genesis hash ${payload.genesisHash}`)
  await assertHashedAccountsEnabled(chain.id)
  const mlDsaGeneration =
    mlDsaProfile === MLDSA_ROTATING_PROFILE
      ? await getRotatingMlDsaGeneration(chain.id, payload, metadataRpc, options?.isShieldedInner)
      : undefined

  return signPjsPayload(metadataRpc, payload, secretKey, curve, { ...options, mlDsaGeneration })
}

const HASHED_ACCOUNTS_ENABLED_KEY = u8aToHex(
  u8aConcat(
    Twox128(new TextEncoder().encode("AdminUtils")),
    Twox128(new TextEncoder().encode("HashedAccountsEnabled"))
  )
)
const SCALE_TRUE = "0x01"

const assertHashedAccountsEnabled = async (chainId: string) => {
  const enabled = await chainConnectorDot.send<string | null>(
    chainId,
    "state_getStorage",
    [HASHED_ACCOUNTS_ENABLED_KEY],
    false
  )
  assert(enabled === SCALE_TRUE, "Quantum-resistant accounts are switched off on this network")
}

/**
 * Each included transaction of a rotating account consumes one nonce and one key generation, and
 * the chain accepts only the stored generation, so the account can have one pending transaction.
 */
const getRotatingMlDsaGeneration = async (
  chainId: string,
  payload: SignerPayloadJSON,
  metadataRpc: HexString,
  isShieldedInner = false
) => {
  const { builder } = getParsedMetadata(metadataRpc)
  const registrations = builder.buildStorage("HashedAccounts", "MlDsaAccounts")
  const systemAccounts = builder.buildStorage("System", "Account")

  const at = await chainConnectorDot.send<HexString>(chainId, "chain_getBlockHash", [], false)
  const [[registration, systemAccount], nextIndex] = await Promise.all([
    Promise.all(
      [registrations, systemAccounts].map((storage) =>
        chainConnectorDot.send<HexString | null>(
          chainId,
          "state_getStorage",
          [storage.keys.enc(payload.address), at],
          false
        )
      )
    ),
    chainConnectorDot.send<number>(chainId, "system_accountNextIndex", [payload.address], false),
  ])
  assert(registration, "Register this account on Bittensor first")

  const { generation } = registrations.value.dec(registration) as { generation: bigint }
  const { nonce } = systemAccount
    ? (systemAccounts.value.dec(systemAccount) as { nonce: number })
    : { nonce: 0 }
  assert(
    BigInt(nextIndex) === BigInt(nonce),
    "Wait until this account's previous transaction is confirmed"
  )
  const pendingBefore = BigInt(payload.nonce) - BigInt(nonce)
  assert(pendingBefore >= 0n, "This transaction's nonce was already used")
  assert(
    pendingBefore === (isShieldedInner ? 1n : 0n),
    "Wait until this account's previous transaction is confirmed"
  )

  return generation + pendingBefore
}
