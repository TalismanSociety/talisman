import log from "../../log"
import type { FetchBalanceResults, IBalanceModule } from "../../types/IBalanceModule"
import { getBalanceDefs } from "../shared"
import type { BalanceDef } from "../shared/types"
import { GammaRequestError, pinGammaBlock } from "./block"
import { MODULE_TYPE } from "./config"
import { toGammaResults } from "./results"
import { type GammaPair, readGammaStorage } from "./storage"

type GammaBalanceDef = BalanceDef<typeof MODULE_TYPE>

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
