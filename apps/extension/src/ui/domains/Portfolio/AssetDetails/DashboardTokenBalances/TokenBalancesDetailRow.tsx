import type { TokenId } from "@talismn/chaindata-provider"
import { AssetBalanceCellValue } from "@ui/domains/Portfolio/AssetBalanceCellValue"
import type { BalancesStatus } from "@ui/hooks/useBalancesStatus"
import { cn } from "@ui/util/cn"

import { ConvictionLockHotkeyTag } from "../ConvictionLockHotkeyTag"
import { GammaPositionTitle } from "../GammaPositionTitle"
import { GammaSpendLimit } from "../GammaSpendLimit"
import type { BalanceDetailRow } from "../useTokenBalances"
import { AssetState } from "./AssetState"
import { LockedExtra } from "./LockedExtra"

export const TokenBalancesDetailRow = ({
  row,
  isLastRow,
  status,
  symbol,
  tokenId,
}: {
  row: BalanceDetailRow
  isLastRow?: boolean
  status: BalancesStatus
  symbol: string
  tokenId: TokenId
}) => {
  const isBorrowed = row.gammaPosition?.kind === "borrowed"
  return (
    <div
      key={row.key}
      className={cn("grid grid-cols-[40%_30%_30%] bg-grey-850", isLastRow && "rounded-b")}
    >
      <div className={cn(isBorrowed && "col-span-2")}>
        <AssetState
          title={
            row.gammaPosition ? (
              <GammaPositionTitle
                position={row.gammaPosition}
                title={row.title}
                spendLimit={row.spendLimit}
                symbol={symbol}
              />
            ) : (
              row.title
            )
          }
          titleSuffix={
            isBorrowed && row.spendLimit ? (
              <span className="block truncate text-body-secondary text-sm">
                <GammaSpendLimit limit={row.spendLimit} symbol={symbol} />
              </span>
            ) : row.lockHotkey ? (
              <ConvictionLockHotkeyTag hotkey={row.lockHotkey} />
            ) : undefined
          }
          description={row.description}
          render
          address={row.address}
          isLoading={row.isLoading}
          locked={row.locked}
        />
      </div>
      {!row.locked && <div></div>}
      <div>
        <AssetBalanceCellValue
          render
          tokens={row.tokens}
          fiat={row.fiat}
          symbol={symbol}
          locked={row.locked && !row.gammaPosition}
          balancesStatus={status}
          className={cn(
            (status.status === "fetching" || row.isLoading) && "animate-pulse transition-opacity"
          )}
        />
      </div>
      {!isBorrowed && row.locked && row.spendLimit && (
        <div className="flex h-16.5 flex-col justify-center whitespace-nowrap p-8 text-right text-body-secondary text-sm">
          <GammaSpendLimit limit={row.spendLimit} symbol={symbol} />
        </div>
      )}
      {!!row.locked && row.meta && tokenId && (
        <LockedExtra
          tokenId={tokenId}
          address={row.address}
          isLoading={status.status === "fetching"}
          rowMeta={row.meta}
        />
      )}
    </div>
  )
}
