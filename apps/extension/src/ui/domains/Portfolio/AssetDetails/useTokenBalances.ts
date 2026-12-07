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

/** gamma another coldkey funded on the account's own key: never part of the balance's total */
export type GammaBorrowedRow = { lender: Address }

export type BalanceDetailRow = {
  key: string | BalanceLockType
  /** omitted on a lent gamma deposit row, which the API key's tag names */
  title?: string
  description?: string
  tokens: BigNumber
  fiat: number | null
  locked: boolean
  /** the account the row belongs to; in one account's view, the other side of its gamma loan */
  address?: Address
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  meta?: any
  /** validator of a dtao conviction lock, or API key of a gamma deposit, if this row is one */
  hotkey?: string
  /** a gamma deposit on another coldkey's key: the account owns it, that key spends it */
  gammaLent?: boolean
  gammaBorrowed?: GammaBorrowedRow
  isLoading?: boolean
  balance: Balance | null
}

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
        hotkey: findDTaoConvictionLock([lock])?.hotkey,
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
          .map(({ hotkey, balance }) => ({
            key: `${b.id}-gamma-${hotkey}`,
            tokens: toTokens(balance, token.decimals),
            fiat: new BalanceFormatter(balance, token.decimals, b.rates).fiat(currency),
            locked: true,
            ...(account
              ? { title: t("Lent"), address: hotkey }
              : { address: b.address, hotkey, gammaLent: true }),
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
      if (!gammaBorrowed) return []
      const { lender, balance } = gammaBorrowed
      return [
        {
          key: `${b.id}-gamma-borrowed`,
          tokens: toTokens(balance, token.decimals),
          fiat: new BalanceFormatter(balance, token.decimals, b.rates).fiat(currency),
          locked: true,
          ...(account
            ? { title: t("Borrowed"), address: lender }
            : { title: t("Lender"), address: b.address, gammaBorrowed: { lender } }),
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
