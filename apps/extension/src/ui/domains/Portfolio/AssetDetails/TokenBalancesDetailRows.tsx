import { partition } from "lodash-es"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import type { BalanceDetailRow } from "./useTokenBalances"

type Props = {
  rows: BalanceDetailRow[]
  children: (row: BalanceDetailRow, isLastRow: boolean) => ReactNode
}

export const TokenBalancesDetailRows = ({ rows, children }: Props) => {
  const { t } = useTranslation()
  const [borrowed, included] = partition(
    rows.filter((row) => row.tokens.gt(0)),
    (row) => row.gammaPosition?.kind === "borrowed"
  )

  return (
    <>
      {included.map((row, i) => children(row, !borrowed.length && i === included.length - 1))}
      {borrowed.length > 0 && (
        <h4 className="border-grey-700 border-t bg-grey-850 px-7 pt-6 font-medium text-body-secondary text-xs sm:px-8">
          {t("Excluded from total")}
        </h4>
      )}
      {borrowed.map((row, i) => children(row, i === borrowed.length - 1))}
    </>
  )
}
