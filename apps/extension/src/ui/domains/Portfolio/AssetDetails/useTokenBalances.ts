import type { Address } from "@core/types/base"
import {
  type Balance,
  BalanceFormatter,
  type BalanceLockType,
  type Balances,
  filterBaseLocks,
  findDTaoConvictionLock,
  getBalanceId,
  getGammaBorrowed,
  getGammaDeposits,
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
import { splitAvailableLocked, useTokenBalancesSummary } from "../useTokenBalancesSummary"
import type { GammaLoan } from "./GammaLoanTitle"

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
  /** the gamma loan the row shows, named in its title */
  gammaLoan?: GammaLoan
  /** tokens a capped gamma loan's spender may use per day; zero: paused; absent: no cap */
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

/**
 * Ids of the balances whose borrowed gamma came from a lender among these same balances: the
 * lender's Lent row already shows that loan.
 */
const getGammaBorrowersOfShownLenders = (balances: Balance[]) => {
  const gamma = balances.filter((b) => b.token?.type === "substrate-gamma")
  const deposits = new Set(
    gamma.flatMap((b) =>
      getGammaDeposits(b.toJSON()).map(({ hotkey }) => loanKey(b.tokenId, hotkey, b.address))
    )
  )
  return new Set(
    gamma
      .filter((b) => {
        const borrowed = getGammaBorrowed(b.toJSON())
        return !!borrowed && deposits.has(loanKey(b.tokenId, b.address, borrowed.lender))
      })
      .map((b) => b.id)
  )
}

const toTokens = (planck: bigint, decimals: number) =>
  BigNumber(planckToTokens(planck.toString(), decimals))

const toSpendLimit = (dailySpendCap: bigint | null, decimals: number) =>
  dailySpendCap === null ? undefined : toTokens(dailySpendCap, decimals)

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

    const borrowersOfShownLenders = getGammaBorrowersOfShownLenders(tokenBalances.each)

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
      : tokenBalances.each.map((b) => {
          const { available } = splitAvailableLocked(b)
          return {
            key: `${b.id}-available`,
            title: t("Available"),
            tokens: BigNumber(available.tokens),
            fiat: available.fiat(currency),
            locked: false,
            address: b.address,
            balance: b,
          }
        })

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
    const reserved = tokenBalances.each.flatMap((b): BalanceDetailRow[] => {
      const token = b.token
      if (token?.type === "substrate-gamma")
        // deposits on the account's own keys are in its Available row
        return getGammaDeposits(b.toJSON())
          .filter(({ ownership }) => ownership === "lent")
          .map(({ hotkey, balance, dailySpendCap }) => ({
            key: `${b.id}-gamma-${hotkey}`,
            tokens: toTokens(balance, token.decimals),
            fiat: new BalanceFormatter(balance, token.decimals, b.rates).fiat(currency),
            locked: true,
            title: t("Lent"),
            gammaLoan: { direction: "lent", counterparty: hotkey },
            spendLimit: toSpendLimit(dailySpendCap, token.decimals),
            // only show address when we're viewing balances for all accounts
            address: account ? undefined : b.address,
            balance: b,
          }))

      return b.reserves.map((reserve, index) => ({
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
    })

    // BORROWED GAMMA
    const borrowed = tokenBalances.each.flatMap((b): BalanceDetailRow[] => {
      const token = b.token
      const gammaBorrowed = token?.type === "substrate-gamma" && getGammaBorrowed(b.toJSON())
      // its lender's Lent row, on this screen too, already shows it
      if (!gammaBorrowed || borrowersOfShownLenders.has(b.id)) return []
      const { lender, balance, dailySpendCap } = gammaBorrowed
      return [
        {
          key: `${b.id}-gamma-borrowed`,
          tokens: toTokens(balance, token.decimals),
          fiat: new BalanceFormatter(balance, token.decimals, b.rates).fiat(currency),
          locked: true,
          title: t("Borrowed"),
          gammaLoan: { direction: "borrowed", counterparty: lender },
          spendLimit: toSpendLimit(dailySpendCap, token.decimals),
          // only show address when we're viewing balances for all accounts
          address: account ? undefined : b.address,
          balance: b,
        },
      ]
    })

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

    return [...available, ...locked, ...reserved, ...borrowed, ...staked]
      .filter((row) => row?.tokens.gt(0))
      .sort(sortBigBy("tokens", true))
  }, [summary, account, t, tokenBalances, tokenId, currency])

  const status = useBalancesStatus(balances)

  return {
    summary,
    token,
    detailRows,
    status,
    network,
  }
}
