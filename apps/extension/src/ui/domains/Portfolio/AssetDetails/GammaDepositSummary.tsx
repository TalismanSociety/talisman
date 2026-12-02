import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { Tokens } from "@ui/domains/Asset/Tokens"
import type BigNumber from "bignumber.js"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { GammaDepositRow } from "./useTokenBalances"

export const GammaDepositSummary = ({
  deposit: { spendable, dailySpendCap, status },
  symbol,
  stacked,
}: {
  deposit: GammaDepositRow
  symbol: string
  stacked?: boolean
}) => {
  const { t } = useTranslation()

  const spendableText = (
    <span className="whitespace-nowrap">
      {t("Spendable")} <Tokens amount={spendable} symbol={symbol} isBalance noCountUp />
    </span>
  )
  const capText = (
    <span className="whitespace-nowrap">
      {status === "paused" ? (
        <span className="text-alert-warn">{t("Paused")}</span>
      ) : dailySpendCap === null ? (
        t("No cap")
      ) : (
        <>
          {t("Daily cap")} <Tokens amount={dailySpendCap} symbol={symbol} isBalance noCountUp />
        </>
      )}
    </span>
  )

  if (stacked)
    return (
      <div className="flex flex-col items-end gap-2">
        {spendableText}
        {capText}
      </div>
    )

  return (
    <DotSeparatedWrap>
      {spendableText}
      {capText}
    </DotSeparatedWrap>
  )
}

const DotSeparatedWrap = ({ children }: { children: ReactNode }) => (
  <div className="overflow-hidden">
    <div className="-ml-6 flex flex-wrap *:before:inline-block *:before:w-6 *:before:text-center *:before:content-['·']">
      {children}
    </div>
  </div>
)

export const GammaLentTag = () => {
  const { t } = useTranslation()

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="shrink-0 cursor-default rounded bg-body/10 px-3 py-1 font-light text-body-secondary text-tiny focus-visible:bg-body/20 focus-visible:text-body"
        >
          {t("Lent")}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {t(
          "You own this. The API key it sits on can spend it. Move it back any time; spent gamma isn't returned."
        )}
      </TooltipContent>
    </Tooltip>
  )
}

export const GammaLentSubtotal = ({ tokens, symbol }: { tokens: BigNumber; symbol: string }) => {
  const { t } = useTranslation()

  return (
    <div className="whitespace-nowrap text-body-secondary text-sm">
      {t("Lent")} <Tokens amount={tokens} symbol={symbol} isBalance noCountUp />
    </div>
  )
}
