import { Tokens } from "@ui/domains/Asset/Tokens"
import type BigNumber from "bignumber.js"
import { Trans, useTranslation } from "react-i18next"

/** a capped gamma loan's daily limit, hidden with the other balances; a zero cap pauses it */
export const GammaSpendLimit = ({ limit, symbol }: { limit: BigNumber; symbol: string }) => {
  const { t } = useTranslation()

  // one span: a flex parent would otherwise lay out the text and the amount as separate items
  return (
    <span>
      {limit.isZero() ? (
        t("Paused")
      ) : (
        <Trans t={t}>
          Daily limit: <Tokens amount={limit} symbol={symbol} isBalance noCountUp />
        </Trans>
      )}
    </span>
  )
}
