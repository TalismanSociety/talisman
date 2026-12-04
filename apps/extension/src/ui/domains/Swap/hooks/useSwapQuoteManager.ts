import { toAmountBucket } from "@common/analytics/buckets"
import { classifyError } from "@common/analytics/errorCategory"
import {
  networkIdForAnalytics,
  tokenIdForAnalytics,
  tokenSymbolForAnalytics,
} from "@common/analytics/funds"
import { toDurationMs } from "@common/analytics/schema"
import { BalanceFormatter } from "@talismn/balances"
import { getErrorMessage } from "@talismn/util"
import { keepPreviousData, useQueries } from "@tanstack/react-query"
import { track } from "@ui/api/track"
import { useLockedValue } from "@ui/hooks/useLockedValue"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { useTokenRatesMap } from "@ui/state/tokenRates"
import { useEffect, useMemo, useRef, useState } from "react"
import type {
  BaseQuote,
  SupportedSwapProtocol,
  SwapModule,
} from "../swap-modules/common.swap-module"
import { SwapProviderUnreachableError } from "../swap-modules/errors"
import { useSwapModules } from "../swaps.api"
import {
  attachFees,
  attachShortfalls,
  flattenQuotes,
  getLaterLegHoldingKeys,
  type QuoteWithFees,
  type Shortfall,
  selectQuote,
  sortQuotes,
} from "./quote-sorting"
import { useHoldings } from "./useHoldings"

const isSameShortfall = (left: Shortfall | null, right: Shortfall | null) =>
  left?.tokenId === right?.tokenId &&
  left?.required === right?.required &&
  left?.available === right?.available

const areSortedQuotesEqual = (left: QuoteWithFees[], right: QuoteWithFees[]): boolean =>
  left.length === right.length &&
  left.every(
    ({ quote, fees, netUsd, shortfall }, index) =>
      right[index]?.quote === quote &&
      right[index]?.fees === fees &&
      right[index]?.netUsd === netUsd &&
      isSameShortfall(right[index]?.shortfall ?? null, shortfall)
  )

type QuoteQueryData = BaseQuote | BaseQuote[] | null

const isBaseQuote = (value: unknown): value is BaseQuote =>
  typeof value === "object" &&
  value !== null &&
  "inputAmountBN" in value &&
  "outputAmountBN" in value &&
  "protocol" in value

const normalizeQuoteData = (value: unknown): QuoteQueryData | undefined => {
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) return value.filter(isBaseQuote)
  return isBaseQuote(value) ? value : undefined
}

/**
 * Fetches quotes from all applicable swap modules using useQueries,
 * sorts them, and derives the selected quote, module, and output amount.
 */
/**
 * The quotes of one provider's query. A query that failed still holds the data of its last
 * success, which the provider has since refused or not answered: offering it would rank an
 * unreachable provider's old quote, maybe as the best one, for as long as it stays unreachable.
 */
const queryQuotes = (result: { isError: boolean; data: unknown }) =>
  normalizeQuoteData(result.isError ? undefined : result.data)

export const useSwapQuoteManager = (params: {
  fromTokenId: string | null
  toTokenId: string | null
  fromSupportMap: Map<string, Set<SupportedSwapProtocol>> | null
  toSupportMap: Map<string, Set<SupportedSwapProtocol>> | null
  fromAmount: bigint | null
  fromAddress: string | null
  toAddress: string | null
  selectedProtocol: SupportedSwapProtocol | null
  selectedSubProtocol: string | undefined
  quoteSorting: "decentalised" | "cheapest" | "fastest" | "bestRate"
  enabled?: boolean
  /** When true, background refetching is paused to freeze the quote (e.g. on the confirm screen) */
  freezeQuote?: boolean
}) => {
  const {
    fromTokenId,
    toTokenId,
    fromSupportMap,
    toSupportMap,
    fromAmount,
    fromAddress,
    toAddress,
    selectedProtocol,
    selectedSubProtocol,
    quoteSorting,
    enabled: enabledProp = true,
    freezeQuote = false,
  } = params

  const tokenRates = useTokenRatesMap()
  const fromToken = useToken(fromTokenId ?? undefined)
  const toToken = useToken(toTokenId ?? undefined)
  const fromNetwork = useNetworkById(fromToken?.networkId)
  const toNetwork = useNetworkById(toToken?.networkId)
  const quoteReport = useMemo(
    () => ({
      from_network_id: networkIdForAnalytics(fromNetwork),
      to_network_id: networkIdForAnalytics(toNetwork),
      from_symbol: tokenSymbolForAnalytics(fromToken),
      to_symbol: tokenSymbolForAnalytics(toToken),
      from_token_id: tokenIdForAnalytics(fromToken),
      to_token_id: tokenIdForAnalytics(toToken),
      usd_bucket: toAmountBucket(
        fromToken && fromAmount !== null
          ? new BalanceFormatter(fromAmount, fromToken.decimals, tokenRates[fromToken.id]).fiat(
              "usd"
            )
          : null
      ),
    }),
    [fromAmount, fromNetwork, fromToken, toNetwork, toToken, tokenRates]
  )

  const enabled = enabledProp && Boolean(fromTokenId && toTokenId && fromAmount)
  const quoteInputKey = useMemo(
    () =>
      [
        fromTokenId ?? "",
        toTokenId ?? "",
        fromAmount?.toString() ?? "",
        fromAddress ?? "",
        toAddress ?? "",
      ].join("|"),
    [fromAmount, fromAddress, fromTokenId, toAddress, toTokenId]
  )

  const swapModules = useSwapModules()

  const applicableModules = useMemo(
    () =>
      fromTokenId && toTokenId && fromSupportMap && toSupportMap
        ? swapModules.filter(
            (m) =>
              fromSupportMap.get(fromTokenId)?.has(m.protocol) &&
              toSupportMap.get(toTokenId)?.has(m.protocol)
          )
        : [],
    [fromTokenId, toTokenId, fromSupportMap, toSupportMap, swapModules]
  )

  const queryResults = useQueries({
    queries: applicableModules.map((module) => ({
      queryKey: [
        "swap-quote",
        module.protocol,
        fromTokenId,
        toTokenId,
        fromAmount?.toString(),
        fromAddress,
        toAddress,
      ],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        module.getQuote(
          {
            fromTokenId,
            toTokenId,
            fromAmount,
            fromAddress,
            toAddress,
            selectedSubProtocol,
            input: "exact",
          },
          signal
        ),
      enabled,
      placeholderData: keepPreviousData,
      // a frozen quote is the one the user reviews: nothing fetches it again, so the route and
      // amounts on the confirm screen are the ones that run
      refetchInterval: freezeQuote ? (false as const) : 20_000,
      refetchOnWindowFocus: !freezeQuote,
      refetchOnReconnect: !freezeQuote,
      retry: false,
    })),
  })

  const isAllQuotesSettled =
    queryResults.every((r) => !r.isLoading && !r.isFetching) ||
    (!enabled && queryResults.length === 0)

  const quoteRequest = useRef<{ key: string; at: number; reported: boolean } | null>(null)
  useEffect(() => {
    if (!enabled || quoteRequest.current?.key === quoteInputKey) return
    quoteRequest.current = { key: quoteInputKey, at: performance.now(), reported: false }
  }, [enabled, quoteInputKey])

  useEffect(() => {
    const request = quoteRequest.current
    if (!enabled || !isAllQuotesSettled || request?.key !== quoteInputKey || request.reported)
      return
    request.reported = true
    queryResults.forEach((result, index) => {
      const protocol = applicableModules[index]?.protocol
      if (result.isError && protocol)
        track("swap_quote_failed", {
          protocol,
          error_category: classifyError(result.error),
          ...quoteReport,
        })
    })
    const quotes = flattenQuotes(queryResults.map(queryQuotes))
    if (quotes.length)
      track("swap_quote_received", {
        quote_count: quotes.length,
        protocols: [...new Set(quotes.map((quote) => quote.protocol))],
        latency_ms: toDurationMs(performance.now() - request.at),
        ...quoteReport,
      })
  }, [applicableModules, enabled, isAllQuotesSettled, queryResults, quoteInputKey, quoteReport])
  const hasQuoteErrorLive = queryResults.length > 0 && queryResults.every((r) => r.isError)
  // a provider gave no answer, so the quotes shown may not hold the best rate
  const hasUnreachableProvider = queryResults.some(
    (r) => r.error instanceof SwapProviderUnreachableError
  )

  // Stable dependencies: only change when actual query data/error state updates
  // (useQueries returns a new array reference every render, so we can't use it directly)
  // a failed refetch leaves dataUpdatedAt as it was, but drops the query's quotes (queryQuotes)
  const quotesDataKey = queryResults.map((r) => `${r.dataUpdatedAt}:${r.isError}`).join(",")
  const errorsDataKey = queryResults.map((r) => r.errorUpdatedAt).join(",")

  // biome-ignore lint/correctness/useExhaustiveDependencies: errorsDataKey is an intentional stable proxy for queryResults error state
  const liveQuoteErrorMessages: string[] = useMemo(
    () => queryResults.filter((r) => r.error instanceof Error).map((r) => getErrorMessage(r.error)),
    [errorsDataKey]
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: quotesDataKey is an intentional stable proxy for queryResults (useQueries returns a new array ref every render)
  const liveQuotes = useMemo(() => flattenQuotes(queryResults.map(queryQuotes)), [quotesDataKey])

  const sourceNativeTokenId = fromNetwork?.nativeTokenId
  const sourceHoldings = useHoldings(
    fromAddress && sourceNativeTokenId
      ? [{ address: fromAddress, tokenId: sourceNativeTokenId }]
      : []
  )
  const laterLegHoldings = useHoldings(liveQuotes.flatMap(getLaterLegHoldingKeys))
  const liveHoldings = useMemo(
    () => [...(sourceHoldings ?? []), ...(laterLegHoldings ?? [])],
    [sourceHoldings, laterLegHoldings]
  )
  const holdings = useLockedValue(liveHoldings, freezeQuote)

  const liveSortedQuotes: QuoteWithFees[] = useMemo(() => {
    const withFees = attachFees(liveQuotes, tokenRates, toToken ?? null)
    return sortQuotes(attachShortfalls(withFees, holdings), quoteSorting)
  }, [liveQuotes, tokenRates, quoteSorting, holdings, toToken])

  const [staleSortedQuotes, setStaleSortedQuotes] = useState<typeof liveSortedQuotes>([])

  useEffect(() => {
    if (!enabled) {
      setStaleSortedQuotes((previous) => (previous.length === 0 ? previous : []))
      return
    }

    if (liveSortedQuotes.length > 0) {
      setStaleSortedQuotes((previous) =>
        areSortedQuotesEqual(previous, liveSortedQuotes) ? previous : liveSortedQuotes
      )
      return
    }

    if (isAllQuotesSettled) {
      setStaleSortedQuotes((previous) => (previous.length === 0 ? previous : []))
    }
  }, [enabled, liveSortedQuotes, isAllQuotesSettled])

  // Persist error state across refetches (same pattern as staleSortedQuotes)
  const [staleQuoteErrorMessages, setStaleQuoteErrorMessages] = useState<string[]>([])

  useEffect(() => {
    if (!enabled) {
      setStaleQuoteErrorMessages((prev) => (prev.length === 0 ? prev : []))
      return
    }

    if (liveQuoteErrorMessages.length > 0) {
      setStaleQuoteErrorMessages((prev) =>
        prev.length === liveQuoteErrorMessages.length &&
        prev.every((m, i) => m === liveQuoteErrorMessages[i])
          ? prev
          : liveQuoteErrorMessages
      )
      return
    }

    if (isAllQuotesSettled) {
      setStaleQuoteErrorMessages((prev) => (prev.length === 0 ? prev : []))
    }
  }, [enabled, liveQuoteErrorMessages, isAllQuotesSettled])

  const sortedQuotes = liveSortedQuotes.length > 0 ? liveSortedQuotes : staleSortedQuotes
  const quoteErrorMessages =
    liveQuoteErrorMessages.length > 0 ? liveQuoteErrorMessages : staleQuoteErrorMessages
  const hasQuoteError =
    hasQuoteErrorLive || (sortedQuotes.length === 0 && quoteErrorMessages.length > 0)
  const isLoadingQuotes =
    queryResults.some((r) => r.isLoading) && sortedQuotes.length === 0 && !hasQuoteError
  const [lastSettledQuoteInputKey, setLastSettledQuoteInputKey] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) {
      setLastSettledQuoteInputKey(null)
      return
    }

    if (isAllQuotesSettled) {
      setLastSettledQuoteInputKey((previous) =>
        previous === quoteInputKey ? previous : quoteInputKey
      )
    }
  }, [enabled, isAllQuotesSettled, quoteInputKey])

  const isQuoteDataCurrent = !enabled || lastSettledQuoteInputKey === quoteInputKey

  // Selected quote
  const selectedQuote: BaseQuote | null = useMemo(
    () => selectQuote(sortedQuotes, selectedProtocol, selectedSubProtocol),
    [sortedQuotes, selectedProtocol, selectedSubProtocol]
  )

  const selectedQuoteFees: number | undefined = useMemo(() => {
    if (!selectedQuote) return undefined
    return sortedQuotes.find(({ quote }) => quote === selectedQuote)?.fees
  }, [sortedQuotes, selectedQuote])

  // Selected module
  const selectedModule: SwapModule | undefined = useMemo(() => {
    if (!selectedQuote) return undefined
    return swapModules.find((m) => m.protocol === selectedQuote.protocol)
  }, [selectedQuote, swapModules])

  // Output amount
  const toAmount: bigint | null = useMemo(() => {
    if (!selectedQuote?.outputAmountBN) return null
    return selectedQuote.outputAmountBN
  }, [selectedQuote])

  return {
    isLoadingQuotes,
    isQuoteDataCurrent,
    isAllQuotesSettled,
    hasQuoteError,
    hasUnreachableProvider,
    quoteErrorMessages,
    sortedQuotes,
    selectedQuote,
    selectedQuoteFees,
    selectedModule,
    toAmount,
  }
}
