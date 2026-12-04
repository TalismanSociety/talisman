import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { Tokens } from "@ui/domains/Asset/Tokens"
import { AccountNameOrAddress } from "@ui/domains/TaoDashboard/shared/AccountNameOrAddress"
import { useAccountByAddress } from "@ui/state/accounts"
import { shortenAddress } from "@ui/util/shortenAddress"
import type BigNumber from "bignumber.js"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { GammaDepositRow } from "./useTokenBalances"

export const GammaDepositSummary = ({
  deposit: { spendable, dailySpendCap, status },
  symbol,
  stacked,
}: {
  deposit: Pick<GammaDepositRow, "spendable" | "dailySpendCap" | "status">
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

const GammaTag = ({ label, tooltip }: { label: string; tooltip: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        className="shrink-0 cursor-default rounded bg-body/10 px-3 py-1 font-light text-body-secondary text-tiny focus-visible:bg-body/20 focus-visible:text-body"
      >
        {label}
      </button>
    </TooltipTrigger>
    <TooltipContent>{tooltip}</TooltipContent>
  </Tooltip>
)

export const GammaLentTag = () => {
  const { t } = useTranslation()

  return (
    <GammaTag
      label={t("Lent")}
      tooltip={t(
        "You own this. The API key it sits on can spend it. Move it back any time; spent gamma isn't returned."
      )}
    />
  )
}

const GammaBorrowedTag = ({ lender }: { lender: string }) => {
  const { t } = useTranslation()
  const account = useAccountByAddress(lender)

  return (
    <GammaTag
      label={t("Borrowed")}
      tooltip={t(
        "Lent to this account by {{lender}}. This account can spend it. It isn't counted in your total, and the lender can take it back at any time.",
        { lender: account?.name ?? shortenAddress(lender, 6, 6) }
      )}
    />
  )
}

/** the lender of borrowed gamma, by name when it is a wallet account or a contact */
export const GammaLender = ({ lender }: { lender: string }) => (
  <span className="flex min-w-0 items-center gap-3 font-normal text-body-secondary text-sm">
    <span className="truncate">
      <AccountNameOrAddress address={lender} />
    </span>
    <GammaBorrowedTag lender={lender} />
  </span>
)

export const GammaSubtotals = ({
  lent,
  borrowed,
  symbol,
}: {
  lent: BigNumber | null
  borrowed: BigNumber | null
  symbol: string
}) => {
  const { t } = useTranslation()

  if (!lent && !borrowed) return null

  return (
    <div className="flex flex-wrap gap-x-6 whitespace-nowrap text-body-secondary text-sm">
      {lent && (
        <div>
          {t("Lent")} <Tokens amount={lent} symbol={symbol} isBalance noCountUp />
        </div>
      )}
      {borrowed && (
        <div>
          {t("Borrowed")} <Tokens amount={borrowed} symbol={symbol} isBalance noCountUp />
        </div>
      )}
    </div>
  )
}
