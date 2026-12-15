import type { Address } from "@core/types/base"
import {
  type Balance,
  BalanceFormatter,
  type BalanceLockType,
  type Balances,
  filterBaseLocks,
  findDTaoConvictionLock,
  getBalanceId,
  getGammaPositions,
  getLockTitle,
  isDTaoClaimableLock,
  isEvmMirrorWithdrawableLock,
} from "@talismn/balances"
import type { TokenId } from "@talismn/chaindata-provider"
import { normalizeAddress } from "@talismn/crypto"
import { planckToTokens } from "@talismn/util"
import { cleanupNomPoolName } from "@ui/domains/Staking/helpers"
import { useBalancesStatus } from "@ui/hooks/useBalancesStatus"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { useSelectedCurrency } from "@ui/state/settings"
import { sortBigBy } from "@ui/util/bigHelper"
import BigNumber from "bignumber.js"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { usePortfolioNavigation } from "../usePortfolioNavigation"
import { useTokenBalancesSummary } from "../useTokenBalancesSummary"
import type { GammaPosition } from "./GammaPositionTitle"

export type BalanceDetailRow = {
  key: string | BalanceLockType
  title: string
  description?: string
  tokens: BigNumber
  fiat: number | null
  locked: boolean
  address?: Address
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  meta?: any
  /** validator (hotkey) a dtao conviction lock is keyed to, if this row is such a lock */
  lockHotkey?: string
  gammaPosition?: GammaPosition
  spendLimit?: BigNumber
  isLoading?: boolean
  balance: Balance | null
}

/** an address that does not decode matches only itself */
const toComparable = (address: string) => {
  try {
    return normalizeAddress(address)
  } catch {
    return address
  }
}

const loanKey = (tokenId: string, borrower: string, lender: string) =>
  `${tokenId}|${toComparable(borrower)}|${toComparable(lender)}`

const toTokens = (planck: bigint, decimals: number) =>
  BigNumber(planckToTokens(planck.toString(), decimals))

type TokenBalancesParams = {
  tokenId: TokenId
  balances: Balances
}

export const useTokenBalances = ({ tokenId, balances }: TokenBalancesParams) => {
  const token = useToken(tokenId)
  const network = useNetworkById(token?.networkId)

  const { selectedAccount: account } = usePortfolioNavigation()
  const { summary, tokenBalances } = useTokenBalancesSummary(balances)
  const { t } = useTranslation()

  const currency = useSelectedCurrency()

  const detailRows = useMemo((): BalanceDetailRow[] => {
    if (!summary) return []

    if (token?.type === "substrate-gamma") {
      const positions = tokenBalances.each.map((balance) => ({
        balance,
        ...getGammaPositions(balance.toJSON()),
      }))
      const shownDeposits = new Set(
        positions.flatMap(({ balance, deposits }) =>
          deposits.map(({ hotkey }) => loanKey(balance.tokenId, hotkey, balance.address))
        )
      )

      return positions
        .flatMap(({ balance, held, deposits, borrowed }) => {
          const row = (
            key: string,
            title: string,
            amount: bigint,
            gammaPosition?: GammaPosition,
            cap?: bigint | null
          ): BalanceDetailRow => ({
            key: `${balance.id}-${key}`,
            title,
            tokens: toTokens(amount, token.decimals),
            fiat: new BalanceFormatter(amount, token.decimals, balance.rates).fiat(currency),
            locked: !!gammaPosition,
            address: account ? undefined : balance.address,
            balance,
            gammaPosition,
            spendLimit: cap == null ? undefined : toTokens(cap, token.decimals),
          })

          const rows = deposits.map(({ hotkey, ownership, balance, dailySpendCap }) =>
            row(
              `gamma-${hotkey}`,
              ownership === "lent" ? t("Lent") : t("Deposited"),
              balance,
              { kind: ownership, address: hotkey },
              dailySpendCap
            )
          )
          if (held > 0n) rows.push(row("held", t("Unallocated"), held))
          if (
            borrowed &&
            !shownDeposits.has(loanKey(balance.tokenId, balance.address, borrowed.lender))
          )
            rows.push(
              row(
                "gamma-borrowed",
                t("Borrowed"),
                borrowed.balance,
                { kind: "borrowed", address: borrowed.lender },
                borrowed.dailySpendCap
              )
            )
          return rows
        })
        .sort(sortBigBy("tokens", true))
    }

    // AVAILABLE
    const available = account
      ? [
          {
            key: "available",
            title: t("Available"),
            tokens: summary.availableTokens,
            fiat: summary.availableFiat,
            locked: false,
            balance: tokenBalances.get(getBalanceId({ address: account.address, tokenId })),
          },
        ]
      : tokenBalances.each.map((b) => ({
          key: `${b.id}-available`,
          title: t("Available"),
          tokens: BigNumber(b.transferable.tokens),
          fiat: b.transferable.fiat(currency),
          locked: false,
          address: b.address,
          balance: b,
        }))

    // LOCKED
    const locked = tokenBalances.each.flatMap((b) =>
      filterBaseLocks(b.locks).map((lock, index) => ({
        key: `${b.id}-locked-${index}`,
        title: getLockTitle(lock, { balance: b }),
        tokens: BigNumber(lock.amount.tokens),
        fiat: lock.amount.fiat(currency),
        locked: true,
        // only show address when we're viewing balances for all accounts
        address: account ? undefined : b.address,
        // dtao conviction locks are keyed to a validator (hotkey) — surface it on the row
        lockHotkey: findDTaoConvictionLock([lock])?.hotkey,
        meta: isDTaoClaimableLock(lock)
          ? { claimable: true }
          : isEvmMirrorWithdrawableLock(lock)
            ? { evmMirrorWithdraw: true }
            : undefined,
        balance: b,
      }))
    )

    // RESERVED
    const reserved = tokenBalances.each.flatMap((b) =>
      b.reserves.map((reserve, index) => ({
        key: `${b.id}-reserved-${index}`,
        title: getLockTitle(reserve, { balance: b }),
        // biome-ignore lint/suspicious/noExplicitAny: legacy
        description: (reserve.meta as any)?.description ?? undefined,
        tokens: BigNumber(reserve.amount.tokens),
        fiat: reserve.amount.fiat(currency),
        locked: true,
        // only show address when we're viewing balances for all accounts
        address: account ? undefined : b.address,
        meta: reserve.meta,
        balance: b,
      }))
    )

    // STAKED (NOM POOLS)
    const staked = tokenBalances.each.flatMap((b) =>
      b.nompools.map((nomPool, index) => ({
        key: `${b.id}-nomPool-${index}`,
        title: getLockTitle(nomPool, { balance: b }),
        // biome-ignore lint/suspicious/noExplicitAny: legacy
        description: cleanupNomPoolName((nomPool.meta as any).description) ?? undefined,
        tokens: BigNumber(nomPool.amount.tokens),
        fiat: nomPool.amount.fiat(currency),
        locked: true,
        // only show address when we're viewing balances for all accounts
        address: account ? undefined : b.address,
        meta: nomPool.meta,
        balance: b,
      }))
    )

    return [...available, ...locked, ...reserved, ...staked]
      .filter((row) => row?.tokens.gt(0))
      .sort(sortBigBy("tokens", true))
  }, [summary, account, t, token, tokenBalances, tokenId, currency])

  const status = useBalancesStatus(balances)

  return {
    summary,
    token,
    detailRows,
    status,
    network,
  }
}
