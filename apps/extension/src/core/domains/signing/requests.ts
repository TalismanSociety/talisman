import type { EthNetworkId } from "@talismn/chaindata-provider"
import { type Account, isAccountBittensorMlDsa } from "@talismn/keyring"
import type { RpcTransactionRequest } from "viem"
import { requestStore } from "../../libs/requests/store"
import { chaindataProvider } from "../../rpcs/chaindata"
import type { Port } from "../../types/base"
import { isRawPayload } from "../../util/isJsonPayload"
import { isBittensorNetworkId } from "../bittensor/constants"
import type { EthRequestSignArguments } from "../ethereum/types"
import type {
  EthSignRequest,
  SolSignRequest,
  SolSignResult,
  SubstrateSigningRequest,
  VrfSigningRequest,
} from "./types"

export const requestEthSendTransaction = (
  url: string,
  request: RpcTransactionRequest,
  ethChainId: EthNetworkId,
  account: Account,
  port: Port
) => {
  return requestStore.createRequest(
    {
      url,
      ethChainId,
      account,
      request,
      type: "eth-send",
      method: "eth_sendTransaction",
    },
    port
  )
}

export const requestEthSign = (
  url: string,
  method:
    | "personal_sign"
    | "eth_signTypedData"
    | "eth_signTypedData_v1"
    | "eth_signTypedData_v3"
    | "eth_signTypedData_v4",
  params: EthRequestSignArguments["params"],
  request: EthSignRequest["request"],
  ethChainId: EthNetworkId,
  account: Account,
  port: Port
) => {
  return requestStore.createRequest(
    {
      url,
      ethChainId,
      account,
      type: "eth-sign",
      method,
      params,
      request,
    },
    port
  )
}

const assertQuantumResistantRequestSupported = async ({
  payload,
  method,
}: SubstrateSigningRequest["request"]) => {
  if (isRawPayload(payload)) throw new Error("Quantum-resistant accounts cannot sign messages")

  const network = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
  if (!network || !isBittensorNetworkId(network.id))
    throw new Error("Quantum-resistant accounts work on Bittensor only")

  if (method !== "createTransaction" && payload.withSignedTransaction !== true)
    throw new Error("Quantum-resistant accounts need a dapp that accepts a signed transaction")
}

export const requestSubstrateSign = async (
  url: string,
  request: SubstrateSigningRequest["request"],
  account: Account,
  port: Port
) => {
  if (isAccountBittensorMlDsa(account)) await assertQuantumResistantRequestSupported(request)

  return requestStore.createRequest(
    {
      type: "substrate-sign",
      url,
      request,
      account,
    },
    port
  )
}

export const requestVrfSign = (
  url: string,
  request: VrfSigningRequest["request"],
  account: Account,
  port: Port
) => {
  return requestStore.createRequest(
    {
      type: "vrf-sign",
      url,
      request,
      account,
    },
    port
  )
}

export const requestSolanaSign = <
  T extends SolSignRequest["type"],
  Req = Extract<SolSignRequest, { type: T }>,
  Res = Extract<SolSignResult, { type: T }>,
>(
  url: string,
  port: Port,
  account: Account,
  request: Req
): Promise<Res> => {
  return requestStore.createRequest(
    {
      type: "sol-sign",
      url,
      request,
      account,
    },
    port
  ) as Promise<Res>
}
