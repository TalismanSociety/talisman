import type { Balances } from "@talismn/balances"
import type { TokenId } from "@talismn/chaindata-provider"

import { TokenBalancesDetailRows } from "../TokenBalancesDetailRows"
import { useTokenBalances } from "../useTokenBalances"
import { ChainTokenBalancesUniswapV2Row } from "./ChainTokenBalancesUniswapV2Row"
import { TokenBalancesDetailRow } from "./TokenBalancesDetailRow"
import { TokenBalancesList } from "./TokenBalancesList"

type TokenBalancesParams = {
  balances: Balances
  tokenId: TokenId
}

export const TokenBalances = ({ balances, tokenId }: TokenBalancesParams) => {
  const { network, summary, token, detailRows, status } = useTokenBalances({
    tokenId,
    balances,
  })

  // wait for data to load
  if (!network || !summary || !token || balances.count === 0) return null

  const isUniswapV2LpToken = balances.each[0]?.source === "evm-uniswapv2"

  return (
    <TokenBalancesList
      tokenId={tokenId}
      token={token}
      balances={balances}
      detailRowsLength={detailRows.length}
      chainOrNetworkId={network.id}
      summary={summary}
      status={status}
      symbol={token.symbol}
    >
      {isUniswapV2LpToken &&
        balances.each
          .filter((balance) => balance.total.planck > 0n)
          .map((balance, i, balances) => (
            <ChainTokenBalancesUniswapV2Row
              key={balance.id}
              balance={balance}
              isLastBalance={balances.length === i + 1}
              status={status}
            />
          ))}
      {!isUniswapV2LpToken && (
        <TokenBalancesDetailRows rows={detailRows}>
          {(row, isLastRow) => (
            <TokenBalancesDetailRow
              key={row.key}
              row={row}
              isLastRow={isLastRow}
              symbol={token.symbol}
              status={status}
              tokenId={tokenId}
            />
          )}
        </TokenBalancesDetailRows>
      )}
    </TokenBalancesList>
  )
}
