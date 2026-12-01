import type { WalletTransactionInfo } from "@core/domains/transactions/types"
import { isTokenIdInTypes, isTokenInTypes } from "@talismn/chaindata-provider"
import type { TokenRiskVerdict } from "@ui/domains/TokenRisk/tokenRiskScan"
import { type FlowStep, flows, useFlow } from "@ui/hooks/analytics/flows"
import { useAdditionalTokenRates } from "@ui/hooks/useAdditionalTokenRates"
import { useBalanceByParams } from "@ui/hooks/useBalancesByParams"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Hex } from "viem"
import { useDTaoStakeValidator } from "./hooks/useDTaoStakeValidator"
import { useSwapAddresses } from "./hooks/useSwapAddresses"
import { useSwapErc20Approval } from "./hooks/useSwapErc20Approval"
import type { SwapInit } from "./hooks/useSwapModal"
import { useSwapQuoteManager } from "./hooks/useSwapQuoteManager"
import { useSwapRun } from "./hooks/useSwapRun"
import type { BaseQuote, SupportedSwapProtocol, SwapView } from "./swap-modules/common.swap-module"
import type { MinedApproval } from "./swap-modules/erc20-approval"
import { getQuoteRateTokenIds } from "./swap-utils"
import { getSwapFormState } from "./swapFormState"
import { useSafeTokens, useSwapAssets } from "./swaps.api"
import { clearUnfinishedSwapsHolding } from "./unfinishedSwaps"

const EMPTY_SAFE_TOKENS = new Set<string>()
const NATIVE_TOKEN_TYPES: Array<"evm-native" | "substrate-native" | "sol-native"> = [
  "evm-native",
  "substrate-native",
  "sol-native",
]

type SwapProviderProps = {
  stateInit: SwapInit | null
  isOpen?: boolean
}

const STEP_OF_VIEW = {
  "form": "form",
  "approve-recipient": "recipient",
  "confirm": "confirm",
  "submitted": null,
} as const satisfies Record<SwapView, FlowStep<typeof flows.swap> | null>

export type { SwapView } from "./swap-modules/common.swap-module"

export const useSwapContextProvider = ({ stateInit, isOpen = false }: SwapProviderProps) => {
  // -- View --
  const [swapView, setSwapView] = useState<SwapView>("form")

  // -- Core form state --
  const [fromTokenId, setFromTokenId] = useState<string | null>(null)
  const [toTokenId, setToTokenId] = useState<string | null>(null)
  const [fromAmount, setFromAmount] = useState<bigint | null>(null)
  const [selectedProtocol, setSelectedProtocol] = useState<SupportedSwapProtocol | null>(null)
  const [selectedSubProtocol, setSelectedSubProtocol] = useState<string | undefined>(undefined)
  const [quoteSorting, setQuoteSorting] = useState<
    "decentalised" | "cheapest" | "fastest" | "bestRate"
  >("bestRate")
  const [reversed, setReversed] = useState(false)
  const [pickedQuote, setPickedQuote] = useState<Pick<
    BaseQuote,
    "protocol" | "subProtocol"
  > | null>(null)
  const isQuotePicked =
    !!pickedQuote &&
    pickedQuote.protocol === selectedProtocol &&
    pickedQuote.subProtocol === selectedSubProtocol

  const pickQuote = useCallback(({ protocol, subProtocol }: BaseQuote) => {
    setPickedQuote({ protocol, subProtocol })
    setSelectedProtocol(protocol)
    setSelectedSubProtocol(subProtocol)
  }, [])

  const autoSelectQuote = useCallback((quote: BaseQuote | null) => {
    setPickedQuote(null)
    setSelectedProtocol(quote?.protocol ?? null)
    setSelectedSubProtocol(quote?.subProtocol)
  }, [])

  // -- Unified address state --
  const [fromAddressRaw, setFromAddressRaw] = useState<string | null>(null)
  const [toAddressRaw, setToAddressRaw] = useState<string | null>(null)

  const {
    fromAddress,
    toAddress,
    setFromAddress,
    setToAddress,
    resetFromAddressManuallySet,
    setFromAddressManuallySet,
  } = useSwapAddresses({
    fromAddress: fromAddressRaw,
    setFromAddress: setFromAddressRaw,
    toAddress: toAddressRaw,
    setToAddress: setToAddressRaw,
    fromTokenId,
    toTokenId,
  })

  // -- Submitted swap state --
  const [submittedTxHash, setSubmittedTxHash] = useState<string | null>(null)
  const [submittedNetworkId, setSubmittedNetworkId] = useState<string | null>(null)
  const [submittedTxInfo, setSubmittedTxInfo] = useState<WalletTransactionInfo | null>(null)

  const gotoSubmitted = useCallback(
    ({
      hash,
      networkId,
      txInfo,
    }: {
      hash: string
      networkId: string
      txInfo: WalletTransactionInfo
    }) => {
      if (fromAddress && fromTokenId) clearUnfinishedSwapsHolding({ fromAddress, fromTokenId })
      setSubmittedTxHash(hash)
      setSubmittedNetworkId(networkId)
      setSubmittedTxInfo(txInfo)
      setSwapView("submitted")
    },
    [fromAddress, fromTokenId]
  )

  const { run, startRun, legSent } = useSwapRun()

  // -- Actions --
  const [approvalCounter, setApprovalCounter] = useState(0)
  const [minedApproval, setMinedApproval] = useState<MinedApproval>()
  const incrementApprovalCounter = useCallback(() => setApprovalCounter((c) => c + 1), [])
  const [approvalHash, setApprovalHash] = useState<Hex | null>(null)

  // -- Acknowledged unsafe tokens (in-memory only, survives modal open/close) --
  const [acknowledgedTokenVerdicts, setAcknowledgedTokenVerdicts] = useState<
    Map<string, TokenRiskVerdict>
  >(() => new Map())
  const acknowledgeToken = useCallback(
    (tokenId: string, verdict: TokenRiskVerdict) =>
      setAcknowledgedTokenVerdicts((prev) => new Map(prev).set(tokenId, verdict)),
    []
  )

  const resetForm = useCallback(() => {
    setSwapView("form")
    setFromTokenId(null)
    setToTokenId(null)
    setFromAmount(null)
    setSelectedProtocol(null)
    setSelectedSubProtocol(undefined)
    setQuoteSorting("bestRate")
    setReversed(false)
    setPickedQuote(null)
    setFromAddressRaw(null)
    setApprovalCounter(0)
    setMinedApproval(undefined)
    setApprovalHash(null)
    setAcknowledgedTokenVerdicts(new Map())
    resetFromAddressManuallySet()
    setSubmittedTxHash(null)
    setSubmittedNetworkId(null)
    setSubmittedTxInfo(null)
  }, [resetFromAddressManuallySet])

  // -- Async data hooks --
  const { data: safeTokens = EMPTY_SAFE_TOKENS } = useSafeTokens()
  const {
    fromAssetIds,
    toAssetIds,
    fromSupportMap,
    toSupportMap,
    isLoadingFromAssets,
    isLoadingToAssets,
  } = useSwapAssets(fromTokenId)

  const { chooseValidator, isChoosingValidator } = useDTaoStakeValidator({
    toTokenId,
    address: toAddress,
    toAssetIds,
    setToTokenId,
  })

  // -- Initialize form from stateInit (one-shot per mount) --
  const fromInitDone = useRef(false)
  const toInitDone = useRef(false)

  useEffect(() => {
    if (!stateInit?.fromTokenId || fromInitDone.current) return
    if (!fromAssetIds?.length) return

    if (fromAssetIds.includes(stateInit.fromTokenId)) {
      setFromTokenId(stateInit.fromTokenId)
      // A native token also pays the swap's fee, so its amount is left to the user, as Max is
      if (stateInit.fromAmount && !isTokenIdInTypes(stateInit.fromTokenId, NATIVE_TOKEN_TYPES))
        setFromAmount(BigInt(stateInit.fromAmount))
      fromInitDone.current = true
    }
  }, [stateInit?.fromTokenId, stateInit?.fromAmount, fromAssetIds])

  useEffect(() => {
    if (!stateInit?.toTokenId || toInitDone.current) return
    if (!toAssetIds?.length) return

    if (toAssetIds.includes(stateInit.toTokenId)) {
      setToTokenId(stateInit.toTokenId)
      toInitDone.current = true
    }
  }, [stateInit?.toTokenId, toAssetIds])

  useEffect(() => {
    if (!stateInit?.fromAddress) return
    setFromAddressRaw(stateInit.fromAddress)
    setFromAddressManuallySet(true)
  }, [stateInit?.fromAddress, setFromAddressManuallySet])

  const {
    isLoadingQuotes,
    isQuoteDataCurrent: isQuoteCurrentForPair,
    isAllQuotesSettled,
    hasQuoteError,
    hasUnreachableProvider,
    quoteErrorMessages,
    sortedQuotes,
    selectedQuote,
    selectedQuoteFees,
    selectedModule,
    toAmount,
  } = useSwapQuoteManager({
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
    enabled: swapView !== "submitted",
    freezeQuote: swapView === "confirm",
  })

  // Register the swap's tokens, and those its quotes charge fees in, for rate fetching, so fiat
  // values show and fees count in the ranking even for tokens of networks the user turned off
  useAdditionalTokenRates(
    useMemo(
      () => [
        fromTokenId,
        toTokenId,
        ...getQuoteRateTokenIds(sortedQuotes.map(({ quote }) => quote)),
      ],
      [fromTokenId, toTokenId, sortedQuotes]
    )
  )

  // the quote on screen is for the destination the validator choice is about to replace
  const isQuoteDataCurrent = isQuoteCurrentForPair && !isChoosingValidator

  // True when stateInit requests token pre-selection but assets haven't loaded yet
  const isInitializing = Boolean(
    (stateInit?.fromTokenId && !fromTokenId && !fromAssetIds) ||
      (stateInit?.toTokenId && !toTokenId && !toAssetIds)
  )

  const reverseRaw = useCallback(() => {
    setFromAmount(null)
    setFromTokenId(toTokenId)
    setToTokenId(fromTokenId)
  }, [fromTokenId, toTokenId])

  const reverse = useCallback(() => {
    reverseRaw()
    resetFromAddressManuallySet()
    setReversed(true)
  }, [reverseRaw, resetFromAddressManuallySet])

  const erc20Approval = useSwapErc20Approval({
    selectedModule,
    fromTokenId,
    toTokenId,
    fromAmount,
    fromAddress,
    toAddress,
    selectedSubProtocol,
    selectedQuote,
    approvalCounter,
    minedApproval,
  })

  const fromBalance = useBalanceByParams({ address: fromAddress, tokenId: fromTokenId })
  const toBalance = useBalanceByParams({ address: toAddress, tokenId: toTokenId })
  const isFromTokenNative = useMemo(
    () => isTokenInTypes(fromBalance?.token, NATIVE_TOKEN_TYPES),
    [fromBalance?.token]
  )

  const onMaxFromAmountClick = useCallback(() => {
    if (isFromTokenNative || !fromBalance?.transferable.planck) return
    setFromAmount(fromBalance.transferable.planck)
  }, [fromBalance, isFromTokenNative])

  useFlow(flows.swap, {
    active: isOpen && !!stateInit,
    entry: stateInit?.entry ?? "dashboard",
    started: {
      prefill_from_token: !!stateInit?.fromTokenId,
      prefill_to_token: !!stateInit?.toTokenId,
    },
    step: STEP_OF_VIEW[swapView],
    attributes: {
      form_state: getSwapFormState({
        fromTokenId,
        toTokenId,
        fromAmount,
        isQuoteDataCurrent,
        quoteCount: sortedQuotes.length,
        transferable: fromBalance?.transferable.planck ?? (fromAddress ? 0n : null),
        gasBuffer: BigInt(selectedQuote?.maxNativeTokenGasBuffer ?? "0"),
      }),
    },
  })

  return {
    fromTokenId,
    setFromTokenId,
    toTokenId,
    setToTokenId,
    fromAmount,
    setFromAmount,
    onMaxFromAmountClick: isFromTokenNative ? undefined : onMaxFromAmountClick,
    fromAddress,
    setFromAddress,
    toAddress,
    setToAddress,
    selectedProtocol,
    selectedSubProtocol,
    quoteSorting,
    setQuoteSorting,
    reverse,
    reversed,
    pickQuote,
    autoSelectQuote,
    isQuotePicked,
    chooseValidator,
    resetForm,
    fromAssetIds,
    toAssetIds,
    fromSupportMap,
    toSupportMap,
    safeTokens,
    acknowledgedTokenVerdicts,
    acknowledgeToken,
    isLoadingFromAssets,
    isLoadingToAssets,
    fromBalance,
    toBalance,
    isInitializing,
    stateInit,
    approvalCounter,
    setApprovalCounter,
    incrementApprovalCounter,
    minedApproval,
    setMinedApproval,
    approvalHash,
    setApprovalHash,

    sortedQuotes,
    selectedQuote,
    selectedQuoteFees,
    selectedModule,
    isLoadingQuotes,
    isQuoteDataCurrent,
    isAllQuotesSettled,
    hasQuoteError,
    hasUnreachableProvider,
    quoteErrorMessages,
    toAmount,
    erc20Approval,

    swapView,
    setSwapView,
    submittedTxHash,
    submittedNetworkId,
    submittedTxInfo,
    gotoSubmitted,
    run,
    startRun,
    legSent,
  }
}
