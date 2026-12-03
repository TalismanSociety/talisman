import { useToken } from "@ui/state/chaindata"
import { useTokenRatesMap } from "@ui/state/tokenRates"
import { useMemo } from "react"
import type { NonEmpty, QuoteLeg } from "../swap-modules/common.swap-module"
import { formatSwapExchangeRate } from "../swap-utils"
import { getAmountsBeforeFees } from "./quote-sorting"

/** "1 fromSymbol = X toSymbol" for the route's amounts with its deducted fees put back */
export const useRateBeforeFees = (legs: NonEmpty<QuoteLeg>, reversed = false) => {
  const fromToken = useToken(legs[0].fromTokenId)
  const toToken = useToken(legs[legs.length - 1]?.toTokenId)
  const tokenRates = useTokenRatesMap()

  return useMemo(() => {
    if (!fromToken || !toToken) return undefined
    const { input, output } = getAmountsBeforeFees(
      legs,
      { from: fromToken.decimals, to: toToken.decimals },
      tokenRates
    )
    return formatSwapExchangeRate({
      fromAmount: input,
      fromDecimals: fromToken.decimals,
      fromSymbol: fromToken.symbol,
      toDecimals: toToken.decimals,
      toSymbol: toToken.symbol,
      outputAmountBN: output,
      reversed,
    })
  }, [fromToken, legs, reversed, toToken, tokenRates])
}
