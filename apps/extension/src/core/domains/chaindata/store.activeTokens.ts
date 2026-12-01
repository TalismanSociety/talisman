import {
  isTokenIdOfType,
  parseSubDTaoTokenId,
  subDTaoTokenId,
  type Token,
  type TokenId,
  type TokenList,
} from "@talismn/chaindata-provider"

import { StorageProvider } from "../../libs/Store"

export type ActiveTokens = Record<TokenId, boolean>

/**
 * Stores the active state of each token, if and only if the user has overriden it.
 * Active state is stored aside of the database table, to allow for bulk reset of the table on a regular basis
 * Default active state is stored in the chaindata-provider, in the isDefault property.
 * We only store overrides here to reduce storage consumption.
 */
class ActiveTokensStore extends StorageProvider<ActiveTokens> {
  constructor(initialData = {}) {
    super("activeTokens", initialData)
  }

  async setActive(tokenId: TokenId, active: boolean) {
    await this.mutate((current) =>
      current[tokenId] === active ? current : { ...current, [tokenId]: active }
    )
  }

  async resetActive(tokenId: TokenId) {
    await this.delete(tokenId)
  }
}

export const activeTokensStore = new ActiveTokensStore()

export const getActiveTokenFlagId = (token: Token): TokenId =>
  token.type === "substrate-dtao" && token.hotkey
    ? subDTaoTokenId(token.networkId, token.netuid)
    : token.id

/** getActiveTokenFlagId for a token known by its id only */
export const getActiveTokenFlagIdOf = (tokenId: TokenId): TokenId => {
  if (!isTokenIdOfType(tokenId, "substrate-dtao")) return tokenId
  const { networkId, netuid, hotkey } = parseSubDTaoTokenId(tokenId)
  return hotkey ? subDTaoTokenId(networkId, netuid) : tokenId
}

export const isTokenActive = (token: Token, activeTokens: ActiveTokens) =>
  Boolean(activeTokens[getActiveTokenFlagId(token)] ?? token.isDefault ?? false)

export const filterActiveTokens = (tokens: TokenList, activeTokens: ActiveTokens) => {
  return Object.fromEntries(
    Object.entries(tokens).filter(([, token]) => isTokenActive(token as Token, activeTokens))
  ) as TokenList
}
