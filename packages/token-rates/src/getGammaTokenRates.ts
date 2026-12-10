import { isTokenOfType, subNativeTokenId, type TokenList } from "@talismn/chaindata-provider"

import type { TokenRateCurrency, TokenRateData, TokenRates, TokenRatesList } from "./types"

/**
 * Rates of the gamma credits in `tokens`. Gamma credits have no market: one is worth 1 USD,
 * converted to each currency with the network's native token cross rate `native[c] / native.usd`.
 * A face value has no market cap or 24h change.
 *
 * @param tokenRates must contain the rates of each gamma network's native token, in usd and in
 * every currency the gamma rates are wanted in
 */
export const getGammaTokenRates = (tokens: TokenList, tokenRates: TokenRatesList) =>
  Object.fromEntries(
    Object.values(tokens)
      .filter((token) => isTokenOfType(token, "substrate-gamma"))
      .map((token) => [token.id, getFaceValueRates(tokenRates[subNativeTokenId(token.networkId)])])
  ) as TokenRatesList

const getFaceValueRates = (nativeRates: TokenRates | null | undefined) => {
  const nativeUsd = nativeRates?.usd?.price
  if (!nativeRates || typeof nativeUsd !== "number" || nativeUsd <= 0) return null

  return Object.fromEntries(
    (Object.entries(nativeRates) as [TokenRateCurrency, TokenRateData | null][]).map(
      ([currency, rate]) => [
        currency,
        typeof rate?.price === "number" ? { price: rate.price / nativeUsd } : null,
      ]
    )
  ) as TokenRates
}
