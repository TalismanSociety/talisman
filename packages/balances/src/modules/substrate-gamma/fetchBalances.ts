import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { uniq } from "lodash-es"
import PQueue from "p-queue"

import log from "../../log"
import type { MiniMetadata } from "../../types"
import type { FetchBalanceResults, IBalanceModule } from "../../types/IBalanceModule"
import { fetchBestBlockHash, getBalanceDefs } from "../shared"
import type { BalanceDef } from "../shared/types"
import {
  fetchBorrowedGammaDeposits,
  fetchMetadataRpcAt,
  fetchOwnedGammaDeposits,
  type GammaCallLimit,
} from "./chain"
import { MODULE_TYPE } from "./config"
import { getMiniMetadata } from "./getMiniMetadata"
import {
  type GammaPlan,
  type GammaReads,
  mergeGammaReads,
  NO_GAMMA_READS,
  planGammaReads,
  toGammaResults,
} from "./reads"
import {
  type GammaPair,
  type GammaStorage,
  gammaSlotId,
  readGammaKeyOwners,
  readGammaStorage,
} from "./storage"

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

type GammaRequest = {
  connector: IChainConnectorDot
  networkId: string
  miniMetadata: MiniMetadata | undefined
}

/** The best block, and gamma metadata of the spec that block runs. */
export const pinGammaBlock = async ({ connector, networkId, miniMetadata }: GammaRequest) => {
  if (!miniMetadata) throw new GammaRequestError("Minimetadata is required for fetching balances")
  if (miniMetadata.source !== MODULE_TYPE)
    throw new GammaRequestError(`Invalid request: miniMetadata source is not ${MODULE_TYPE}`)
  if (miniMetadata.chainId !== networkId)
    throw new GammaRequestError(`Invalid request: Expected chainId is ${networkId}`)

  const at = await fetchBestBlockHash(connector, networkId)
  const { specVersion } = await connector.send<{ specVersion: number }>(
    networkId,
    "state_getRuntimeVersion",
    [at]
  )
  const metadataRpc =
    specVersion === miniMetadata.specVersion
      ? miniMetadata.data
      : await getUpgradedMetadataRpc(connector, networkId, specVersion, at)
  if (!metadataRpc)
    throw new GammaRequestError(`Spec ${specVersion} of ${networkId} has no ${MODULE_TYPE} support`)

  return { connector, networkId, metadataRpc, at }
}

/** The public finney RPC answers a burst of runtime calls with "RPC work limit exceeded". */
const RUNTIME_CALLS_IN_FLIGHT = 4

const runGammaPlan = async (
  block: Awaited<ReturnType<typeof pinGammaBlock>>,
  { funded, borrowed }: GammaPlan,
  signal: AbortSignal | undefined
): Promise<GammaReads> => {
  const queue = new PQueue({ concurrency: RUNTIME_CALLS_IN_FLIGHT })
  const limit: GammaCallLimit = (call) => queue.add(call, { signal })
  const [fundedDeposits, borrowedDeposits] = await Promise.all([
    fetchOwnedGammaDeposits({ ...block, limit, coldkeys: funded.map(({ account }) => account) }),
    fetchBorrowedGammaDeposits({
      ...block,
      limit,
      slots: borrowed.map(({ netuid, account }) => ({ netuid, hotkey: account })),
    }),
  ])
  return {
    funded: new Map(
      funded.map(({ account, seen }) => [
        account,
        {
          seen,
          value:
            fundedDeposits.get(account) ?? new Error(`No ${MODULE_TYPE} answer for ${account}`),
        },
      ])
    ),
    borrowed: new Map(
      borrowed.map(({ netuid, account, seen }, i) => [
        gammaSlotId(netuid, account),
        { seen, value: borrowedDeposits[i] },
      ])
    ),
  }
}

/**
 * Brings the reads of `pairs` up to date at one best block: reads their storage, then runs only
 * the runtime calls that storage shows are out of date. The returned reads are marked with the
 * storage of that block, never with a storage push that the block may not hold yet. Once `signal`
 * aborts it sends nothing more and throws.
 */
export const readGammaBalances = async (
  request: GammaRequest,
  pairs: GammaPair[],
  reads: GammaReads,
  refresh: boolean,
  signal?: AbortSignal
): Promise<{ reads: GammaReads; owners: GammaStorage["owners"] }> => {
  const block = await pinGammaBlock(request)
  signal?.throwIfAborted()
  const storage = await readGammaStorage(block, pairs)
  signal?.throwIfAborted()
  const plan = planGammaReads(pairs, storage, reads, refresh)
  const next = mergeGammaReads(
    mergeGammaReads(reads, plan.settled),
    await runGammaPlan(block, plan, signal)
  )
  signal?.throwIfAborted()
  if (storage.fundedKeys) return { reads: next, owners: storage.owners }

  const fundedKeys = [...next.funded.values()].flatMap(({ value }) =>
    value instanceof Error ? [] : value.map(({ hotkey }) => hotkey)
  )
  return { reads: next, owners: await readGammaKeyOwners(block, uniq(fundedKeys)) }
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
    const { reads, owners } = await readGammaBalances(
      { connector, networkId, miniMetadata },
      toGammaPairs(balanceDefs),
      NO_GAMMA_READS,
      false
    )
    return toGammaResults(networkId, balanceDefs, reads, owners)
  } catch (err) {
    return toGammaFailure(networkId, balanceDefs, err)
  }
}
