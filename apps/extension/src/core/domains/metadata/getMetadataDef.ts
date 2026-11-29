import {
  attachErrorCategory,
  classifyError,
  type ErrorCategory,
} from "@common/analytics/errorCategory"
import { DEBUG } from "@common/constants"
import { log } from "@common/log"
import type { DotNetwork, DotNetworkId, NetworkId } from "@talismn/chaindata-provider"
import { fetchBestMetadata, MAX_SUPPORTED_METADATA_VERSION } from "@talismn/sapi"
import { getConstantValueFromMetadata, getMetadataVersion } from "@talismn/scale"
import { type HexString, isHexString } from "@talismn/util"
import { withRetry } from "viem"
import { db } from "../../db"
import { chainConnectorDot } from "../../rpcs/chain-connector-dot"
import { chaindataProvider } from "../../rpcs/chaindata"
import { reportError } from "../analytics/errorReporting"
import type { TalismanMetadataDef } from "../substrate/types"
import { getRuntimeVersion } from "./getRuntimeVersion"
import { decodeMetadataRpc, encodeMetadataRpc } from "./helpers"
import { metadataUpdatesStore } from "./metadataUpdates"
import { RuntimeMismatchError } from "./RuntimeMismatchError"

const CACHE_RESULTS = new Map<string, TalismanMetadataDef>()
const CACHE_PROMISES = new Map<string, Promise<TalismanMetadataDef | undefined>>()

const getResultCacheKey = (genesisHash: HexString, specVersion?: number) =>
  specVersion === undefined || !genesisHash ? null : `${genesisHash}-${specVersion}`
const getPromiseCacheKey = (chainIdOrHash: string, specVersion?: number) =>
  [chainIdOrHash, specVersion ?? ""].join("-")

/**
 *
 * @param chainIdOrHash chainId or genesisHash
 * @param specVersion
 * @returns
 */
export const getMetadataDef = async (
  chainIdOrHash: string,
  specVersion?: number
): Promise<TalismanMetadataDef | undefined> => {
  const cacheKey = getPromiseCacheKey(chainIdOrHash, specVersion)

  // prevent concurrent calls that would fetch the same data
  if (!CACHE_PROMISES.has(cacheKey))
    CACHE_PROMISES.set(
      cacheKey,
      getMetadataDefInner(chainIdOrHash, specVersion)
        .catch(async (error: unknown) => {
          await reportUnexpectedFailure(chainIdOrHash, error)
          throw error
        })
        .finally(() => {
          CACHE_PROMISES.delete(cacheKey)
        })
    )

  return CACHE_PROMISES.get(cacheKey)
}

const EXPECTED_FAILURES: readonly ErrorCategory[] = ["runtime_mismatch", "unsupported"]

const reportUnexpectedFailure = async (chainIdOrHash: string, error: unknown) => {
  if (EXPECTED_FAILURES.includes(classifyError(error))) return

  const networkId = await getChainAndGenesisHashFromIdOrHash(chainIdOrHash).then(
    ([chain]) => chain?.id,
    () => undefined
  )
  reportError(error, { networkId })
}

const unableToFindMetadata = (genesisHash: HexString) =>
  new Error(`Unable to find metadata for chain ${genesisHash}`)

const getMetadataDefInner = async (
  chainIdOrHash: string,
  specVersion?: number
): Promise<TalismanMetadataDef | undefined> => {
  const [chain, genesisHash] = await getChainAndGenesisHashFromIdOrHash(chainIdOrHash)

  const cacheKey = getResultCacheKey(genesisHash, specVersion)
  if (cacheKey && CACHE_RESULTS.has(cacheKey)) return CACHE_RESULTS.get(cacheKey)

  let storeMetadata: TalismanMetadataDef | undefined
  try {
    storeMetadata = await db.metadata.get(genesisHash)

    // having a metadataRpc on expected specVersion is ideal scenario, don't go further
    if (storeMetadata?.metadataRpc && specVersion === storeMetadata.specVersion)
      if (
        // TODO remove this check once PAPI handles metadata hash for v16
        getMetadataVersion(decodeMetadataRpc(storeMetadata.metadataRpc)) <=
        MAX_SUPPORTED_METADATA_VERSION
      )
        return storeMetadata
  } catch (cause) {
    const message = `Failed to load chain metadata from the db for chain ${genesisHash}`
    const error = new Error(message, { cause })
    log.error(error)
    throw error
  }

  // TODO remove this block once PAPI handles metadata hash for v16
  if (
    storeMetadata?.metadataRpc &&
    getMetadataVersion(decodeMetadataRpc(storeMetadata.metadataRpc)) >
      MAX_SUPPORTED_METADATA_VERSION
  )
    storeMetadata = undefined

  if (!chain) {
    if (specVersion !== undefined) throw unableToFindMetadata(genesisHash)
    log.warn(`Metadata for unknown chain isn't up to date`, storeMetadata?.chain ?? genesisHash)
    return storeMetadata
  }

  try {
    const { specVersion: runtimeSpecVersion } = await getRuntimeVersion(chain.id)
    if (specVersion !== undefined && specVersion !== runtimeSpecVersion)
      throw new RuntimeMismatchError(chain.name, specVersion, runtimeSpecVersion)

    // if specVersion wasn't specified, but store version is up to date, look no further
    if (storeMetadata?.metadataRpc && runtimeSpecVersion === storeMetadata.specVersion)
      return storeMetadata

    // check cache using runtimeSpecVersion
    const cacheKey = getResultCacheKey(genesisHash, runtimeSpecVersion) as string
    if (CACHE_RESULTS.has(cacheKey)) return CACHE_RESULTS.get(cacheKey)

    // mark as updating in database (can be picked up by frontend via subscription)
    metadataUpdatesStore.set(genesisHash, true)

    // developer helpers to test all states, uncomment as needed
    // if (DEBUG) await sleep(5_000)
    // if (DEBUG) throw new Error("Failed to update metadata (debugging)")

    // fetch the metadataDef from the chain
    const newData = await withRetry(() =>
      fetchMetadataDefFromChain(chain, genesisHash, runtimeSpecVersion)
    )
    metadataUpdatesStore.set(genesisHash, false)

    if (!newData) {
      if (specVersion !== undefined) throw unableToFindMetadata(genesisHash)
      return
    }

    // save in cache
    CACHE_RESULTS.set(cacheKey, newData)

    // if requested version is outdated, cache it and return it without updating store
    if (storeMetadata && runtimeSpecVersion < storeMetadata.specVersion) return newData

    // persist in store
    await db.metadata.put(newData)

    return newData
  } catch (cause) {
    metadataUpdatesStore.set(genesisHash, false)
    if (specVersion !== undefined) throw cause

    const error = new Error("Failed to update metadata", { cause })
    log.error(error)
    reportError(error, { networkId: chain.id })
  }

  return storeMetadata
}

export const getChainAndGenesisHashFromIdOrHash = async (chainIdOrGenesisHash: string) => {
  const chainId = !isHexString(chainIdOrGenesisHash) ? chainIdOrGenesisHash : null
  const hash = isHexString(chainIdOrGenesisHash) ? chainIdOrGenesisHash : null

  const chain = chainId
    ? await chaindataProvider.getNetworkById(chainId, "polkadot")
    : hash
      ? await chaindataProvider.getNetworkByGenesisHash(hash)
      : null

  const genesisHash = hash ?? chain?.genesisHash
  if (!genesisHash)
    throw attachErrorCategory(new Error(`Unknown chain: ${chainIdOrGenesisHash}`), "unsupported")

  return [chain, genesisHash] as const
}

export const fetchMetadataDefFromChain = async (
  chain: DotNetwork,
  genesisHash: `0x${string}`,
  runtimeSpecVersion?: number,

  /** defaults to `getLatestMetadataRpc`, but can be overridden */
  fetchMethod: (chainId: NetworkId) => Promise<`0x${string}`> = getLatestMetadataRpc
): Promise<TalismanMetadataDef | undefined> => {
  const [metadataRpc, chainProperties] = await Promise.all([
    fetchMethod(chain.id),
    chainConnectorDot.send(chain.id, "system_properties", [], true),
  ])

  // unable to get data from rpc, return nothing
  if (!metadataRpc || !chainProperties) return

  const { spec_version } = getConstantValueFromMetadata<{ spec_version: number }>(
    metadataRpc,
    "System",
    "Version"
  )
  if (runtimeSpecVersion !== undefined && spec_version !== runtimeSpecVersion)
    throw new Error(
      `specVersion mismatch: expected ${runtimeSpecVersion}, metadata got ${spec_version}`
    )

  return {
    genesisHash,
    chain: chain.name,
    specVersion: spec_version,
    ss58Format: chainProperties.ss58Format,
    tokenSymbol: Array.isArray(chainProperties.tokenSymbol)
      ? chainProperties.tokenSymbol[0]
      : chainProperties.tokenSymbol,
    tokenDecimals: Array.isArray(chainProperties.tokenDecimals)
      ? chainProperties.tokenDecimals[0]
      : chainProperties.tokenDecimals,
    metaCalls: undefined, // won't be used anymore, yeet
    metadataRpc: encodeMetadataRpc(metadataRpc),
  } as TalismanMetadataDef
}

// useful for developer when testing updates
if (DEBUG) {
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  const hostObj = globalThis as any

  hostObj.clearMetadata = async () => {
    await db.metadata.clear()
    CACHE_RESULTS.clear()
  }

  hostObj.makeOldMetadata = async () => {
    const allMetadata = await db.metadata.toArray()
    await db.metadata.bulkPut(allMetadata.map((m) => ({ ...m, specVersion: 1 })))
    CACHE_RESULTS.clear()
  }
}

const getLatestMetadataRpc = (chainId: DotNetworkId) =>
  fetchBestMetadata((method, params, isCacheable) =>
    chainConnectorDot.send(chainId, method, params, isCacheable, { expectErrors: true })
  )

export const getLegacyMetadataRpc = (chainId: DotNetworkId) =>
  chainConnectorDot.send<HexString>(chainId, "state_getMetadata", [], true)
