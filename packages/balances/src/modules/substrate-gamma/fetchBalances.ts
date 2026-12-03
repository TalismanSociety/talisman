import type { IChainConnectorDot } from "@talismn/chain-connectors"

import log from "../../log"
import type { MiniMetadata } from "../../types"
import type { FetchBalanceResults, IBalanceModule } from "../../types/IBalanceModule"
import { fetchBestBlockHash, getBalanceDefs, hasStorageItem } from "../shared"
import { parseMetadataRpcCached } from "../shared/parseMetadataRpcCached"
import type { BalanceDef } from "../shared/types"
import { fetchMetadataRpcAt, GAMMA_BALANCES, PALLET } from "./chain"
import { MODULE_TYPE } from "./config"
import { getMiniMetadata } from "./getMiniMetadata"
import { toGammaResults } from "./results"
import { type GammaPair, readGammaStorage } from "./storage"

type GammaBalanceDef = BalanceDef<typeof MODULE_TYPE>

/** The request is wrong or the chain has no gamma. Reported as it is, not as a failed fetch. */
class GammaRequestError extends Error {
  override name = "GammaRequestError"
}

export const toGammaPairs = (balanceDefs: GammaBalanceDef[]): GammaPair[] =>
  balanceDefs.map(({ token, address }) => ({ netuid: token.netuid, account: address }))

export const toGammaFailure = (
  networkId: string,
  balanceDefs: GammaBalanceDef[],
  err: unknown
): FetchBalanceResults => {
  if (!(err instanceof GammaRequestError))
    log.warn(`Failed to fetch balances for ${MODULE_TYPE}`, { err })
  const error =
    err instanceof GammaRequestError
      ? err
      : new Error(`Failed to fetch ${MODULE_TYPE} balances on ${networkId}`, { cause: err })
  return {
    success: [],
    errors: balanceDefs.map(({ token, address }) => ({ tokenId: token.id, address, error })),
  }
}

const upgradedMetadataRpcs = new Map<string, { specVersion: number; data: `0x${string}` | null }>()

const getUpgradedMetadataRpc = async (
  connector: IChainConnectorDot,
  networkId: string,
  specVersion: number,
  at: `0x${string}`
) => {
  const cached = upgradedMetadataRpcs.get(networkId)
  if (cached?.specVersion === specVersion) return cached.data

  const metadataRpc = await fetchMetadataRpcAt(connector, networkId, at)
  const { data } = getMiniMetadata({ networkId, specVersion, metadataRpc })
  upgradedMetadataRpcs.set(networkId, { specVersion, data })
  log.info(`Built ${MODULE_TYPE} metadata for spec ${specVersion} on ${networkId}`)
  return data
}

/**
 * Mini-metadata published by an older library keeps no `GammaBalances`, at an older spec or at
 * the spec the chain runs.
 */
const isCurrent = (miniMetadata: MiniMetadata, specVersion: number) =>
  specVersion === miniMetadata.specVersion &&
  (!miniMetadata.data ||
    hasStorageItem(
      parseMetadataRpcCached(miniMetadata.data).unifiedMetadata,
      PALLET,
      GAMMA_BALANCES
    ))

export const fetchBlockNumber = async (
  connector: IChainConnectorDot,
  networkId: string,
  at?: `0x${string}`
) => {
  const { number } = await connector.send<{ number: string }>(
    networkId,
    "chain_getHeader",
    at ? [at] : []
  )
  return BigInt(number)
}

/** The best block, its number, and gamma metadata of the spec that block runs. */
export const pinGammaBlock = async ({
  connector,
  networkId,
  miniMetadata,
}: {
  connector: IChainConnectorDot
  networkId: string
  miniMetadata: MiniMetadata | undefined
}) => {
  if (!miniMetadata) throw new GammaRequestError("Minimetadata is required for fetching balances")
  if (miniMetadata.source !== MODULE_TYPE)
    throw new GammaRequestError(`Invalid request: miniMetadata source is not ${MODULE_TYPE}`)
  if (miniMetadata.chainId !== networkId)
    throw new GammaRequestError(`Invalid request: Expected chainId is ${networkId}`)

  const at = await fetchBestBlockHash(connector, networkId)
  const [{ specVersion }, now] = await Promise.all([
    connector.send<{ specVersion: number }>(networkId, "state_getRuntimeVersion", [at]),
    fetchBlockNumber(connector, networkId, at),
  ])
  const metadataRpc = isCurrent(miniMetadata, specVersion)
    ? miniMetadata.data
    : await getUpgradedMetadataRpc(connector, networkId, specVersion, at)
  if (!metadataRpc)
    throw new GammaRequestError(`Spec ${specVersion} of ${networkId} has no ${MODULE_TYPE} support`)

  return { connector, networkId, metadataRpc, at, now }
}

export const fetchBalances: IBalanceModule<typeof MODULE_TYPE>["fetchBalances"] = async ({
  networkId,
  tokensWithAddresses,
  connector,
  miniMetadata,
}) => {
  if (!tokensWithAddresses.length) return { success: [], errors: [] }

  const balanceDefs = getBalanceDefs<typeof MODULE_TYPE>(tokensWithAddresses)
  try {
    const block = await pinGammaBlock({ connector, networkId, miniMetadata })
    return toGammaResults(
      balanceDefs,
      await readGammaStorage(block, toGammaPairs(balanceDefs)),
      block.now
    )
  } catch (err) {
    return toGammaFailure(networkId, balanceDefs, err)
  }
}
