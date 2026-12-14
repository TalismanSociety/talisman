import { TEST } from "@common/constants"
import { log } from "@common/log"
import { encodeAnyAddress, isBittensorPqCurve, signSubstrate } from "@talismn/crypto"
import { sr25519SignVrf } from "@talismn/substrate-vrf"
import type { HexString } from "@talismn/util"
import { addTrailingSlash, assert, u8aToHex, u8aWrapBytes, validateHexString } from "@talismn/util"
import { isEqual } from "lodash-es"
import { ExtensionHandler } from "../../libs/Handler"
import { requestStore } from "../../libs/requests/store"
import { windowManager } from "../../libs/WindowManager"
import { chaindataProvider } from "../../rpcs/chaindata"
import type { MessageTypes, RequestType, ResponseType } from "../../types"
import type { Port } from "../../types/base"
import { isJsonPayload } from "../../util/isJsonPayload"
import { urlToOrigin } from "../../util/urlToDomain"
import { withSecretKey } from "../keyring/withSecretKey"
import { watchSubstrateTransaction } from "../transactions/watchSubstrateTransaction"
import {
  assembleSubstrateTransaction,
  getPayloadMetadataRpc,
  signSubstratePayload,
} from "./signSubstratePayload"
import { assertExtensionsMatch } from "./txPayloadV1"
import type {
  KnownSigningRequestApprove,
  KnownSigningRequestIdOnly,
  RequestSign,
  RequestSigningApproveSignature,
  SignerPayloadJSON,
  SignerPayloadRaw,
} from "./types"
import { parseVrfSignPayload } from "./vrf"

/**
 * Only return `signedTransaction` to the dapp when the wallet actually altered the payload
 * (CheckMetadataHash injection). When returned needlessly, older @polkadot/api releases rebuild
 * the extrinsic from a hardcoded field list that drops chain-specific payload fields (e.g. Avail's
 * `appId`), attaching our signature to different bytes => "1010: bad signature" on submission.
 * Without it, the dapp assembles the extrinsic from its own payload with its own registry.
 */
const isPayloadModified = (
  original: SignerPayloadJSON | SignerPayloadRaw,
  modified: SignerPayloadJSON | undefined
) => !!modified && !isEqual(modified, original)

const assertCreateTransactionMatches = async (request: RequestSign) => {
  if (request.method !== "createTransaction") return
  const metadataRpc = await getPayloadMetadataRpc(request.payload)
  assertExtensionsMatch(request.payload, request.extensions, metadataRpc)
}

// the store only drops a request through resolve/reject, so throwing alone would leave it queued
const rejectApprovalFailure = (reject: (error: Error) => void, val: string | Error): never => {
  const error = typeof val === "string" ? new Error(val) : val
  reject(error)
  throw error
}

export default class SigningHandler extends ExtensionHandler {
  private async signingApprove({
    id,
    payload: modifiedPayload,
  }: KnownSigningRequestApprove<"substrate-sign">) {
    const queued = requestStore.getRequest(id)

    assert(queued, "Unable to find request")
    // the approval paths share an id space
    assert(queued.type === "substrate-sign", "Not a substrate signing request")

    const { reject, request, resolve } = queued

    const address = encodeAnyAddress(queued.account.address)

    await assertCreateTransactionMatches(request).catch((err) => rejectApprovalFailure(reject, err))
    const result = await withSecretKey(address, async (secretKey, curve) => {
      const { payload: originalPayload } = request
      const payload = modifiedPayload || originalPayload
      let signature: HexString | undefined
      let signedTransaction: HexString | Uint8Array | undefined

      if (isJsonPayload(payload)) {
        const genesisHash = validateHexString(payload.genesisHash)
        const chain = await chaindataProvider.getNetworkByGenesisHash(genesisHash)

        const signed = await signSubstratePayload(payload, secretKey, curve, {
          // chaindata override of the signature type prefix (LAOS signing quirk),
          // auto-detected from the chain metadata when not set
          hasExtrinsicSignatureTypePrefix:
            typeof chain?.hasExtrinsicSignatureTypePrefix === "boolean"
              ? chain.hasExtrinsicSignatureTypePrefix
              : undefined,
        })
        signature = signed.signature
        // a quantum-resistant extrinsic cannot be rebuilt from its placeholder signature
        if (
          request.method === "createTransaction" ||
          isBittensorPqCurve(curve) ||
          (payload.withSignedTransaction && isPayloadModified(originalPayload, modifiedPayload))
        )
          signedTransaction = signed.signedTransaction

        // notify user about transaction progress
        if (chain) {
          await watchSubstrateTransaction(chain, payload, signed.signedTransactionBytes, {
            siteUrl: queued.url,
            notifications: true,
          })
        } else if (!TEST) {
          log.warn(
            "Unable to find chain for genesis hash, transaction will not be watched",
            payload.genesisHash
          )
        }
      } else {
        // raw bytes request: wrap with <Bytes>...</Bytes> unless already wrapped, no signature type prefix
        // (matches polkadot-js RequestBytesSign.sign)
        signature = u8aToHex(signSubstrate(curve, secretKey, u8aWrapBytes(payload.data)))
      }

      resolve({
        id,
        signature,
        signedTransaction,
      })
    })
    if (!result.ok) rejectApprovalFailure(reject, result.val)
    return true
  }

  private async signingApproveVrf({ id }: KnownSigningRequestIdOnly<"vrf-sign">) {
    const queued = requestStore.getRequest(id)

    assert(queued, "Unable to find request")
    // a SignerPayloadRaw parses as a VrfSignPayload, so only the type stops a cross-path approval
    assert(queued.type === "vrf-sign", "Not a VRF signing request")

    const { reject, request, resolve, url } = queued
    const address = encodeAnyAddress(queued.account.address)

    // re-parse: the secret key must never run on bytes that skipped the boundary validation
    const { data, context } = parseVrfSignPayload(request.payload)

    // the output is bound to the requesting site, so the origin comes from the queued url only;
    // scheme included: http and https on the same host must not share an identity
    const origin = urlToOrigin(url)
    assert(origin.ok && origin.val, "Unable to determine the requesting site")

    const result = await withSecretKey(address, async (secretKey, curve) => {
      assert(curve === "sr25519", "VRF signing is only supported for sr25519 accounts")

      const signature = u8aToHex(sr25519SignVrf(secretKey, data, { origin: origin.val, context }))

      resolve({ id, signature })
    })
    if (!result.ok) rejectApprovalFailure(reject, result.val)
    return true
  }

  private async signingApproveExternal({
    id,
    signature,
    payload: modifiedPayload,
  }: RequestSigningApproveSignature): Promise<boolean> {
    const queued = requestStore.getRequest(id)
    assert(queued, "Unable to find request")
    // the approval paths share an id space
    assert(queued.type === "substrate-sign", "Not a substrate signing request")

    const { request, url } = queued
    await assertCreateTransactionMatches(request).catch((err) =>
      rejectApprovalFailure(queued.reject, err)
    )
    const { payload: originalPayload } = request
    const payload = modifiedPayload || originalPayload

    let signedTransaction: HexString | Uint8Array | undefined

    if (isJsonPayload(payload)) {
      const genesisHash = validateHexString(payload.genesisHash)
      const chain = await chaindataProvider.getNetworkByGenesisHash(genesisHash)

      const returnsSignedTransaction =
        request.method === "createTransaction" ||
        (chain &&
          payload.withSignedTransaction &&
          isPayloadModified(originalPayload, modifiedPayload))

      const assembled =
        returnsSignedTransaction || chain
          ? await assembleSubstrateTransaction(payload, signature).catch((cause) => {
              if (returnsSignedTransaction) throw cause
              log.warn("Unable to assemble the signed transaction to watch it", { cause })
              return null
            })
          : null
      if (returnsSignedTransaction) signedTransaction = assembled?.signedTransaction

      if (chain && assembled) {
        await watchSubstrateTransaction(chain, payload, assembled.signedTransactionBytes, {
          siteUrl: url,
          notifications: true,
        })
      } else if (!chain && !TEST) {
        log.warn(
          "Unable to find chain for genesis hash, transaction will not be watched",
          payload.genesisHash
        )
      }
    }

    queued.resolve({ id, signature, signedTransaction })

    return true
  }

  private async signingCancel({ id }: KnownSigningRequestIdOnly<"substrate-sign" | "vrf-sign">) {
    /*
     * This method used for both Eth and Polkadot requests
     */
    const queued = requestStore.getRequest(id)
    assert(queued, "Unable to find request")

    queued.reject(new Error("Cancelled"))

    return true
  }

  private async signingApproveSignet({ id }: RequestType<"pri(signing.approveSign.signet)">) {
    const queued = requestStore.getRequest(id)

    assert(queued, "Unable to find request")
    assert(queued.account.type === "signet", "Invalid Signet account")
    assert(typeof queued.account.url === "string", "Invalid Signet account")

    const { request, url } = queued

    const params = new URLSearchParams({
      id: queued.id,
      calldata: (request.payload as SignerPayloadJSON).method,
      account: queued.account.address,
      genesisHash: queued.account.genesisHash || "",
      dapp: url,
    })

    // close popup so Signet signing page can be open in full screen normal browser
    // users will most likely stay on Signet anyway to review the pending tx
    // so the popup is not needed here and can be closed
    windowManager.popupClose()
    await chrome.tabs.create({
      url: `${addTrailingSlash(queued.account.url)}sign?${params.toString()}`,
      active: true,
    })

    return true
  }

  public async handle<TMessageType extends MessageTypes>(
    _id: string,
    type: TMessageType,
    request: RequestType<TMessageType>,
    _port: Port
  ): Promise<ResponseType<TMessageType>> {
    switch (type) {
      case "pri(signing.approveSign)":
        return await this.signingApprove(request as RequestType<"pri(signing.approveSign)">)

      case "pri(signing.approveSign.hardware)":
        return await this.signingApproveExternal(request as RequestSigningApproveSignature)

      case "pri(signing.approveSign.qr)":
        return await this.signingApproveExternal(request as RequestSigningApproveSignature)

      case "pri(signing.cancel)":
        return this.signingCancel(request as RequestType<"pri(signing.cancel)">)

      case "pri(signing.approveSign.signet)":
        return this.signingApproveSignet(request as RequestType<"pri(signing.approveSign.signet)">)

      case "pri(signing.approveSign.vrf)":
        return await this.signingApproveVrf(request as RequestType<"pri(signing.approveSign.vrf)">)

      default:
        throw new Error(`Unable to handle message of type ${type}`)
    }
  }
}
