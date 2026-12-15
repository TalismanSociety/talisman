import type { Balances } from "@talismn/balances"
import type { TokenId } from "@talismn/chaindata-provider"

import { TokenBalancesDetailRows } from "../TokenBalancesDetailRows"
import { useTokenBalances } from "../useTokenBalances"
import { TokenBalancesDetailRow } from "./TokenBalancesDetailRow"
import { TokenBalancesList } from "./TokenBalancesList"
import { TokenBalancesUniswapV2Row } from "./TokenBalancesUniswapV2Row"

type TokenBalancesParams = {
  balances: Balances
  tokenId: TokenId
}

export const PopupTokenBalances = ({ balances, tokenId }: TokenBalancesParams) => {
  const {
    network: chainOrNetwork,
    summary,
    token,
    detailRows,
    status,
  } = useTokenBalances({
    tokenId,
    balances,
  })

  // wait for data to load
  if (!chainOrNetwork || !summary || !token || balances.count === 0) return null

  const isUniswapV2LpToken = balances.each[0]?.source === "evm-uniswapv2"

  return (
    <TokenBalancesList
      tokenId={tokenId}
      balances={balances}
      detailRowsLength={detailRows.length}
      chainOrNetworkId={chainOrNetwork.id}
    >
      {isUniswapV2LpToken &&
        balances.each
          .filter((balance) => balance.total.planck > 0n)
          .map((balance, i, balances) => (
            <TokenBalancesUniswapV2Row
              key={balance.id}
              balance={balance}
              isLastBalance={balances.length === i + 1}
              status={status}
            />
          ))}
      {!isUniswapV2LpToken && (
        <TokenBalancesDetailRows rows={detailRows}>
          {(row, isLastRow) => {
            const { symbol } = token
            const { meta: { dynamicInfo = {} } = {}, title } = row

            const balanceDetailSymbol = title.toLowerCase().includes("subnet")
              ? dynamicInfo?.tokenSymbol
              : symbol
            return (
              <TokenBalancesDetailRow
                key={row.key}
                row={row}
                isLastRow={isLastRow}
                symbol={balanceDetailSymbol}
                status={status}
                tokenId={tokenId}
              />
            )
          }}
        </TokenBalancesDetailRows>
      )}
    </TokenBalancesList>
  )
}
