import {
  isTokenInTypes,
  type Network,
  subNativeTokenId,
  type TokenId,
  type TokenList,
} from "@talismn/chaindata-provider"

import { type ActiveNetworks, isNetworkActive } from "../chaindata/store.activeNetworks"
import { type ActiveTokens, filterActiveTokens } from "../chaindata/store.activeTokens"

/** Returns active tokens of active networks, merged with the tokens their rates depend on. */
export const getTokensForRates = (
  allTokens: TokenList,
  activeTokens: ActiveTokens,
  networks: Network[],
  activeNetworks: ActiveNetworks,
  additionalTokenIds: Iterable<TokenId>
): TokenList => {
  // tokens of inactive networks get no rates, mirroring the balances pipeline
  const activeNetworkIds = new Set(
    networks.filter((network) => isNetworkActive(network, activeNetworks)).map(({ id }) => id)
  )
  const tokensList = Object.fromEntries(
    Object.entries(filterActiveTokens(allTokens, activeTokens)).filter(([, token]) =>
      activeNetworkIds.has(token.networkId)
    )
  ) as TokenList

  const addToken = (tokenId: TokenId) => {
    if (!tokensList[tokenId] && allTokens[tokenId]) tokensList[tokenId] = allTokens[tokenId]
  }

  // additionally registered tokens (e.g. swap tokens) get rates regardless of active states
  for (const tokenId of additionalTokenIds) addToken(tokenId)

  // gamma and alpha are priced from their network's native token rates, which must be fetched
  // even when the user turned the native token off
  for (const token of Object.values(tokensList))
    if (isTokenInTypes(token, ["substrate-gamma", "substrate-dtao"]))
      addToken(subNativeTokenId(token.networkId))

  return tokensList
}
