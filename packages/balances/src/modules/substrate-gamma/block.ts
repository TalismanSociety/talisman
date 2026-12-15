import { toHex } from "@polkadot-api/utils"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { MAX_SUPPORTED_METADATA_VERSION } from "@talismn/sapi"
import { distinctUntilChanged, Observable } from "rxjs"
import { u32 } from "scale-ts"

import log from "../../log"
import type { MiniMetadata } from "../../types"
import { fetchBestBlockHash, hasStorageItem, isStaleRpcError } from "../shared"
import { parseMetadataRpcCached } from "../shared/parseMetadataRpcCached"
import { GAMMA_BALANCES, PALLET } from "./chain"
import { MODULE_TYPE } from "./config"
import { getMiniMetadata } from "./getMiniMetadata"

/** The request is wrong or the chain has no gamma. Reported as it is, not as a failed fetch. */
export class GammaRequestError extends Error {
  override name = "GammaRequestError"
}

const fetchMetadataRpcAt = (connector: IChainConnectorDot, networkId: string, at: `0x${string}`) =>
  connector.send<`0x${string}`>(networkId, "state_call", [
    "Metadata_metadata_at_version",
    toHex(u32.enc(MAX_SUPPORTED_METADATA_VERSION)),
    at,
  ])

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

/**
 * The spec version the chain runs, pushed once and then on each runtime upgrade. A StaleRpcError
 * does not end the stream: the connector keeps the subscription and re-issues it on reconnect.
 */
export const watchSpecVersion = (connector: IChainConnectorDot, networkId: string) =>
  new Observable<number>((subscriber) => {
    const unsubscribe = connector.subscribe(
      networkId,
      "state_subscribeRuntimeVersion",
      "state_runtimeVersion",
      [],
      (error, result: { specVersion: number } | null) => {
        if (error) {
          if (isStaleRpcError(error)) log.warn(`Runtime version subscription stale on ${networkId}`)
          else subscriber.error(error)
        } else if (result) subscriber.next(result.specVersion)
      },
      false
    )
    unsubscribe.catch((error) => subscriber.error(error))
    return () => {
      unsubscribe.then(
        (unsub) => unsub("state_unsubscribeRuntimeVersion"),
        () => {}
      )
    }
  }).pipe(distinctUntilChanged())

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
