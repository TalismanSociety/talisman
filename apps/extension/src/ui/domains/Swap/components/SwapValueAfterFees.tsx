import type { TokenId } from "@talismn/chaindata-provider"
import { getCurrencyFractionDigits } from "@talismn/util"
import { Fiat } from "@ui/domains/Asset/Fiat"
import { useToken } from "@ui/state/chaindata"
import { useSelectedCurrency } from "@ui/state/settings"
import { useTokenRatesMap } from "@ui/state/tokenRates"
import { cn } from "@ui/util/cn"
import type BigNumber from "bignumber.js"
import { type FC, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { getValueAfterFees } from "../hooks/quote-sorting"
import type { QuoteFee } from "../swap-modules/common.swap-module"

/** What `planck` of `tokenId` is worth in the selected currency less `feesPaidOnTop`, null while a price is missing */
export const useValueAfterFees = (
  tokenId: TokenId | undefined,
  planck: bigint | undefined,
  feesPaidOnTop: QuoteFee[] | null
) => {
  const token = useToken(tokenId)
  const tokenRates = useTokenRatesMap()
  const currency = useSelectedCurrency()

  return useMemo(
    () =>
      token && planck !== undefined && feesPaidOnTop
        ? getValueAfterFees(
            { tokenId: token.id, decimals: token.decimals, planck },
            feesPaidOnTop,
            tokenRates,
            currency
          )
        : null,
    [currency, feesPaidOnTop, planck, token, tokenRates]
  )
}

/** A value that rounds to zero in the currency's smallest unit shows as zero, never as a negative zero */
export const SwapNetValue: FC<{ net: BigNumber; className?: string }> = ({ net, className }) => {
  const currency = useSelectedCurrency()
  const isZero = net.decimalPlaces(getCurrencyFractionDigits(currency)).isZero()
  const amount = isZero ? 0 : net.toNumber()

  return (
    <Fiat
      amount={amount}
      noCountUp
      className={cn(amount < 0 ? "text-alert-warn" : "text-white", className)}
    />
  )
}

export const SwapValueAfterFeesRow: FC<{ net: BigNumber }> = ({ net }) => {
  const { t } = useTranslation()

  return (
    <div className="flex w-full items-center justify-between gap-8 px-8 text-xs">
      <div className="text-body-secondary">{t("Value after fees")}</div>
      <SwapNetValue net={net} className="font-semibold" />
    </div>
  )
}
