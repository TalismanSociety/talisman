import { InfoIcon } from "@talismn/icons"
import { Skeleton } from "@ui/components/Skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { Fiat } from "@ui/domains/Asset/Fiat"
import { TokensAndFiat } from "@ui/domains/Asset/TokensAndFiat"
import { useToken } from "@ui/state/chaindata"
import { useSelectedCurrency } from "@ui/state/settings"
import { useTokenRatesMap } from "@ui/state/tokenRates"
import BigNumber from "bignumber.js"
import type { ComponentProps, FC, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { getDeductedFees, toPlanck } from "../hooks/quote-sorting"
import type { QuoteFee } from "../swap-modules/common.swap-module"

/** A row of fees with their total, or nothing without fees */
export const SwapFeesRow: FC<{
  fees: QuoteFee[]
  isLoading: boolean
  label: ReactNode
}> = ({ fees, isLoading, label }) =>
  fees.length ? (
    <div className="flex min-h-11 items-center justify-between gap-8">
      <div className="whitespace-nowrap text-body-secondary text-xs">{label}</div>
      {isLoading ? (
        <Skeleton className="text-xs">0.0000 TKN ($0.00)</Skeleton>
      ) : (
        <FeesTotal fees={fees} />
      )}
    </div>
  ) : null

const BreakdownLabel: FC<{ label: string; fees: QuoteFee[] }> = ({ label, fees }) => (
  <>
    {label}
    <Tooltip placement="top">
      <TooltipTrigger asChild>
        <span className="ml-2">
          <InfoIcon className="inline align-text-top" />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <FeesBreakdown fees={fees} />
      </TooltipContent>
    </Tooltip>
  </>
)

/** The fees charged on top of the swap other than gas */
export const SwapOtherFees: FC<{ fees: QuoteFee[]; isLoading: boolean }> = ({
  fees,
  isLoading,
}) => {
  const { t } = useTranslation()
  const otherFees = fees.filter((fee) => fee.additional && !fee.gas)

  return (
    <SwapFeesRow
      fees={otherFees}
      isLoading={isLoading}
      label={<BreakdownLabel label={t("Other Fees")} fees={otherFees} />}
    />
  )
}

/** The fees taken out of the amounts the swap shows */
export const SwapDeductedFees: FC<{ fees: QuoteFee[]; isLoading: boolean }> = ({
  fees,
  isLoading,
}) => {
  const { t } = useTranslation()
  const deductedFees = getDeductedFees(fees)

  return (
    <SwapFeesRow
      fees={deductedFees}
      isLoading={isLoading}
      label={<BreakdownLabel label={t("Fees already deducted")} fees={deductedFees} />}
    />
  )
}

const FeesBreakdown: FC<{ fees: QuoteFee[] }> = ({ fees }) => (
  <div className="flex flex-col gap-2 whitespace-nowrap text-sm">
    {fees.map((fee) => (
      <div key={`${fee.name}-${fee.tokenId}`} className="flex w-full justify-between gap-8">
        <div>{fee.name}:</div>
        <FeeAmount fee={fee} noTooltip noCountUp />
      </div>
    ))}
  </div>
)

const FeesTotal: FC<{ fees: QuoteFee[] }> = ({ fees }) => {
  const [firstFee] = fees
  const isSingleToken = fees.every((fee) => fee.tokenId === firstFee?.tokenId)

  return firstFee && isSingleToken ? (
    <FeeAmount
      fee={{
        ...firstFee,
        amount: fees.reduce((total, fee) => total.plus(fee.amount), BigNumber(0)),
      }}
      className="text-right text-body-secondary text-xs"
      tokensClassName="text-body"
      fiatClassName="text-body-secondary"
    />
  ) : (
    <FiatTotal fees={fees} />
  )
}

const FiatTotal: FC<{ fees: QuoteFee[] }> = ({ fees }) => {
  const tokenRates = useTokenRatesMap()
  const currency = useSelectedCurrency()
  const total = fees.reduce(
    (sum, fee) => sum.plus(fee.amount.times(tokenRates[fee.tokenId]?.[currency]?.price ?? 0)),
    BigNumber(0)
  )

  return <Fiat className="text-body text-xs" amount={total.toNumber()} noCountUp />
}

const FeeAmount: FC<
  { fee: QuoteFee } & Omit<ComponentProps<typeof TokensAndFiat>, "tokenId" | "planck">
> = ({ fee, ...props }) => {
  const { t } = useTranslation()
  const token = useToken(fee.tokenId)

  return token ? (
    <TokensAndFiat {...props} tokenId={fee.tokenId} planck={toPlanck(fee, token.decimals)} />
  ) : (
    <div className="text-body-secondary text-xs">{t("Unknown token")}</div>
  )
}
