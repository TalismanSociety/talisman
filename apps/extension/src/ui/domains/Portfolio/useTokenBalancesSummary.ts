import {
  type Balance,
  BalanceFormatter,
  type Balances,
  getGammaBorrowed,
  getGammaDeposits,
} from "@talismn/balances"
import { isNetworkDot, type Network, type Token } from "@talismn/chaindata-provider"
import { normalizeAddress } from "@talismn/crypto"
import type { TokenRatesList } from "@talismn/token-rates"
import { isNotNil } from "@talismn/util"
import { useNetworksMapById, useTokensMap } from "@ui/state/chaindata"
import { useSelectedCurrency } from "@ui/state/settings"
import BigNumber from "bignumber.js"
import { uniq } from "lodash-es"
import { useMemo } from "react"

export type BalanceSummary = {
  totalTokens: BigNumber
  totalFiat: number | null
  lockedTokens: BigNumber
  lockedFiat: number | null
  availableTokens: BigNumber
  availableFiat: number | null
}

/**
 * A balance's total, what it can spend and what is locked. Gamma credits on the account's own keys
 * are its to spend, so they count as available; credits it lent to another key stay locked. Gamma
 * it borrowed is in no balance's own total: `countsBorrowed` adds it to the locked amount.
 */
export const splitBalance = (b: Balance, countsBorrowed: boolean) => {
  if (b.token?.type !== "substrate-gamma")
    return { total: b.total, available: b.transferable, locked: b.unavailable }

  const json = b.toJSON()
  const own = getGammaDeposits(json)
    .filter(({ ownership }) => ownership === "balance")
    .reduce((sum, { balance }) => sum + balance, 0n)
  const borrowed = countsBorrowed ? (getGammaBorrowed(json)?.balance ?? 0n) : 0n
  const format = (planck: bigint) => new BalanceFormatter(planck, b.decimals ?? undefined, b.rates)

  return {
    total: format(b.total.planck + borrowed),
    available: format(b.transferable.planck + own),
    locked: format(b.unavailable.planck - own + borrowed),
  }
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
 * Ids of the balances whose borrowed gamma came from a lender among these same balances. The
 * lender's deposit already shows and counts it, so the borrower's side must do neither.
 */
export const getGammaBorrowersOfShownLenders = (balances: Balance[]) => {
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

const DEFAULT_SUMMARY: BalanceSummary = {
  totalTokens: BigNumber(0),
  totalFiat: null,
  lockedTokens: BigNumber(0),
  lockedFiat: null,
  availableTokens: BigNumber(0),
  availableFiat: null,
}

const isRelayDotNetwork = (network: Network) =>
  isNetworkDot(network) && network.topology.type === "relay"

// This assumes that all balances are for the same token (or clones, such as DOT + xcDOT)
const useBestTokenForSymbol = (balances: Balances) => {
  const tokensById = useTokensMap()
  const networksById = useNetworksMapById()
  const currency = useSelectedCurrency()

  return useMemo(() => {
    // use best token by market cap, if any
    const balancesByMarketCap = balances.each
      .filter((b) => !!b.rates?.[currency]?.marketCap)
      .sort((a, b) => (b.rates?.[currency]?.marketCap ?? 0) - (a.rates?.[currency]?.marketCap ?? 0))

    if (balancesByMarketCap.length) {
      const token = tokensById[balancesByMarketCap[0].tokenId]
      if (token) return token
    }

    const matches = uniq(balances.each.map((t) => t.tokenId))
      .map((id) => tokensById[id])
      .filter(isNotNil)

    const isTestnet = (token: Token) => !!networksById[token.networkId]?.isTestnet

    if (matches.length === 1) return matches[0]

    return (
      // priority to token from a relay chain
      // mainnet relay native
      matches?.find((t) => !isTestnet(t) && isRelayDotNetwork(networksById[t.networkId])) ??
      // mainnet solo/para native
      matches?.find((t) => !isTestnet(t) && ["substrate-native", "evm-native"].includes(t.type)) ??
      // mainnet which has an image
      matches?.find((t) => !isTestnet(t) && t.logo) ??
      // testnet relay
      matches?.find(
        (t) =>
          isTestnet(t) &&
          ["substrate-native", "evm-native"].includes(t.type) &&
          isRelayDotNetwork(networksById[t.networkId])
      ) ??
      // testnet solo/para native
      matches?.find((t) => isTestnet(t) && ["substrate-native", "evm-native"].includes(t.type)) ??
      // testnet which has an image
      matches?.find((t) => isTestnet(t) && t.logo) ??
      // fallback
      matches?.[0]
    )
  }, [balances.each, currency, tokensById, networksById])
}

export const useTokenBalancesSummary = (balances: Balances) => {
  const tokenBalances = useMemo(() => balances.filterMirrorTokens(), [balances])
  const token = useBestTokenForSymbol(tokenBalances)
  const currency = useSelectedCurrency()

  const tokenBalanceRates = useMemo(
    () =>
      tokenBalances.each.reduce<TokenRatesList>((tokenBalanceRates, balance) => {
        if (balance.rates) tokenBalanceRates[balance.tokenId] = balance.rates
        return tokenBalanceRates
      }, {}),
    [tokenBalances]
  )

  const summary = useMemo(() => {
    if (tokenBalances.count < 1) return DEFAULT_SUMMARY

    const fiatDefaultValue = tokenBalances.each.some(
      (b) => b.token && tokenBalanceRates[b.token.id]
    )
      ? 0
      : null

    const borrowersOfShownLenders = getGammaBorrowersOfShownLenders(tokenBalances.each)

    // sum is only available for fiat, so we sum ourselves both tokens & fiat
    const summary = tokenBalances.each.reduce<BalanceSummary>(
      ({ totalTokens, totalFiat, lockedTokens, lockedFiat, availableTokens, availableFiat }, b) => {
        const { total, available, locked } = splitBalance(b, !borrowersOfShownLenders.has(b.id))
        return {
          totalTokens: totalTokens.plus(total.tokens),
          totalFiat:
            b.token && tokenBalanceRates[b.token.id]
              ? (totalFiat ?? 0) + (total.fiat(currency) ?? 0)
              : totalFiat,
          lockedTokens: lockedTokens.plus(locked.tokens),
          lockedFiat:
            b.token && tokenBalanceRates[b.token.id]
              ? (lockedFiat ?? 0) + (locked.fiat(currency) ?? 0)
              : lockedFiat,
          availableTokens: availableTokens.plus(available.tokens),
          availableFiat:
            b.token && tokenBalanceRates[b.token.id]
              ? (availableFiat ?? 0) + (available.fiat(currency) ?? 0)
              : availableFiat,
        }
      },
      {
        totalTokens: BigNumber(0),
        totalFiat: fiatDefaultValue,
        lockedTokens: BigNumber(0),
        lockedFiat: fiatDefaultValue,
        availableTokens: BigNumber(0),
        availableFiat: fiatDefaultValue,
      }
    )

    return summary
  }, [currency, tokenBalanceRates, tokenBalances])

  return {
    token,
    rate: token?.id !== undefined ? tokenBalanceRates[token?.id]?.[currency] : undefined,
    summary,
    tokenBalances,
    tokenBalanceRates,
  }
}
