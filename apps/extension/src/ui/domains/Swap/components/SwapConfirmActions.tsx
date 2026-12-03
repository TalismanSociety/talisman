import { toAmountBucket } from "@common/analytics/buckets"
import { classifyError } from "@common/analytics/errorCategory"
import { networkIdForAnalytics, tokenSymbolForAnalytics } from "@common/analytics/funds"
import { toSlippagePercent } from "@common/analytics/schema"
import { signerOf } from "@common/analytics/transactions"
import { BalanceFormatter } from "@talismn/balances"
import { networkIdFromTokenId } from "@talismn/chaindata-provider"
import { serializeTransaction } from "@talismn/solana"
import { getErrorMessage, planckToTokens } from "@talismn/util"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@ui/components/Button"
import { useEthTransaction } from "@ui/domains/Ethereum/useEthTransaction"
import { withPricing } from "@ui/domains/Ethereum/withPricing"
import { RiskAnalysisProvider } from "@ui/domains/Sign/risk-analysis/context"
import { useEvmTransactionRiskAnalysis } from "@ui/domains/Sign/risk-analysis/ethereum/useEvmTransactionRiskAnalysis"
import { useSolTransactionRiskAnalysis } from "@ui/domains/Sign/risk-analysis/solana/useSolTransactionRiskAnalysis"
import type { TxSubmitButtonTransaction } from "@ui/domains/Sign/TxSubmitButton/types"
import { parseDTaoLeg } from "@ui/domains/Staking/Bittensor/utils/dTaoLeg"
import { useGetFeeEstimate } from "@ui/domains/Staking/shared/useGetFeeEstimate"
import { useErrorShown } from "@ui/hooks/analytics/errorShown"
import { flows } from "@ui/hooks/analytics/flows"
import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"
import { useExistentialDeposit } from "@ui/hooks/useExistentialDeposit"
import { useFeeBalanceCheck } from "@ui/hooks/useFeeBalanceCheck"
import { useGetSolanaFeeEstimate } from "@ui/hooks/useGetSolanaFeeEstimate"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { useAccountByAddress } from "@ui/state/accounts"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { useTokenRates } from "@ui/state/tokenRates"
import { useSolanaRpc } from "@ui/util/solana/useSolanaRpc"
import BigNumber from "bignumber.js"
import { type FC, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { Hex } from "viem"
import { buildSwapTransaction, quoteLegsKey } from "../buildSwapTransaction"
import {
  getAdditionalFeePlanck,
  getLaterLegHoldingKeys,
  getShortfall,
  isPaidOnTop,
} from "../hooks/quote-sorting"
import { useHoldings } from "../hooks/useHoldings"
import { useLaterLegApprovals } from "../hooks/useLegApprovals"
import { useQuoteApproval } from "../hooks/useQuoteApproval"
import { useConfirmReadiness, useSwapPostSubmit } from "../hooks/useSwapConfirmation"
import { SWAP_SLIPPAGE_DEFAULT, toSlippageDecimal, useSwapSlippage } from "../hooks/useSwapSlippage"
import { useSwap } from "../SwapProvider"
import {
  classifyFeeEstimationError,
  classifySwapError,
  getSwapErrorMessage,
  type SwapConfirmError,
} from "../swap-errors"
import type {
  BaseQuote,
  QuoteFee,
  SwapModule,
  SwapModuleTransaction,
  SwapTransactionContext,
} from "../swap-modules/common.swap-module"
import { nonceAfter } from "../swap-modules/erc20-approval"
import { getSwapRouteReport } from "../swapRouteReport"
import { useSwapModules } from "../swaps.api"
import { BittensorLegDetails, useLegMevShield } from "./BittensorLegDetails"
import { SwapOtherFees } from "./SwapOtherFees"
import { SwapSlippageDrawer } from "./SwapSlippageDrawer"
import { SwapTxCardError, SwapTxCards, SwapTxLayout, useSwapTxContext } from "./SwapTxCard"
import {
  SwapApprovalDetails,
  SwapLegDetails,
  SwapRiskRow,
  SwapRunNotice,
  SwapSlippageRow,
  SwapTxFeeRows,
  type SwapTxProvider,
  SwapTxSentFeeRows,
} from "./SwapTxDetails"
import { SwapTxSubmitButton } from "./SwapTxSubmitButton"
import { SwapValueAfterFeesRow, useValueAfterFees } from "./SwapValueAfterFees"
import {
  activeSwapTxKey,
  type SwapTxCardModel,
  swapQuoteTxFacts,
  swapTxCards,
  withBlockingError,
} from "./swapTxCards"

const useFirstLegModule = (
  quote: BaseQuote | null | undefined,
  selectedModule: SwapModule | null | undefined
) => {
  const swapModules = useSwapModules()
  return useMemo(() => {
    if (!quote || quote.legs.length === 1) return selectedModule
    return swapModules.find((module) => module.protocol === quote.legs[0].protocol)
  }, [quote, selectedModule, swapModules])
}

export const SwapConfirmActions: FC<{ containerId: string; children?: ReactNode }> = ({
  containerId,
  children,
}) => {
  const { t } = useTranslation()
  const {
    swapView,
    fromBalance,
    fromAddress,
    toAddress,
    fromTokenId,
    toTokenId,
    fromAmount,
    toAmount,
    selectedModule: swapModule,
    selectedQuote,
    sortedQuotes,
    selectedSubProtocol: subProtocol,
    reversed,
    isQuotePicked,
    isQuoteDataCurrent,
    gotoSubmitted,
    approvalCounter,
    minedApproval,
    setSwapView,
    setApprovalHash,
    startRun,
  } = useSwap()
  const queryClient = useQueryClient()

  const fromToken = useToken(fromTokenId ?? undefined)
  const toToken = useToken(toTokenId ?? undefined)
  const fromNetwork = useNetworkById(fromToken?.networkId)

  const isReady = useConfirmReadiness(swapView)
  const [slippagePercent] = useSwapSlippage()
  const slippageDrawer = useOpenClose()
  const supportsSlippage = swapModule?.supportsSlippageSetting === true

  // Increments each time the confirm view is entered, forcing a fresh exchange query
  const confirmEntryCounter = useRef(0)
  useEffect(() => {
    if (swapView === "confirm") confirmEntryCounter.current++
  }, [swapView])

  const protocol = swapModule?.protocol
  const approval = useQuoteApproval()
  const needsApproval = approval.isNeeded
  const approvalEthTx = approval.ethTx
  const [signFailure, setSignFailure] = useState<string>()

  const substrateNetwork = useNetworkById(fromToken?.networkId ?? undefined)
  const existentialDeposit = useExistentialDeposit(substrateNetwork?.nativeTokenId)
  const allowReap = useMemo(
    () =>
      !!fromBalance &&
      fromAmount !== null &&
      !!existentialDeposit &&
      fromBalance.transferable.planck - fromAmount < existentialDeposit.planck,
    [existentialDeposit, fromAmount, fromBalance]
  )

  const { data: sapi } = useScaleApi(
    fromToken?.platform === "polkadot" ? fromToken.networkId : null
  )

  const solanaRpc = useSolanaRpc(fromToken?.platform === "solana" ? fromToken.networkId : null)

  const firstLegModule = useFirstLegModule(selectedQuote, swapModule)

  const exchangeAndTransactionQuery = useQuery({
    queryKey: [
      "swap-exchange-transaction",
      swapModule?.protocol,
      fromTokenId,
      toTokenId,
      fromAddress,
      toAddress,
      fromAmount?.toString(),
      selectedQuote?.protocol,
      selectedQuote?.subProtocol,
      selectedQuote?.outputAmountBN?.toString(),
      quoteLegsKey(selectedQuote),
      subProtocol,
      allowReap,
      approvalCounter,
      supportsSlippage ? slippagePercent.toString() : "",
      confirmEntryCounter.current,
    ],
    queryFn: async ({ signal }) => {
      if (
        !firstLegModule ||
        !selectedQuote ||
        !fromTokenId ||
        !toTokenId ||
        !fromAddress ||
        !toAddress ||
        !fromAmount
      )
        throw new Error("Missing params")

      const context: SwapTransactionContext = sapi
        ? { platform: "polkadot", sapi, allowReap }
        : solanaRpc
          ? { platform: "solana", rpc: solanaRpc }
          : { platform: "ethereum" }

      return buildSwapTransaction({
        module: firstLegModule,
        quote: selectedQuote,
        fromTokenId,
        toTokenId,
        fromAddress,
        toAddress,
        fromAmount,
        context,
        slippage: toSlippageDecimal(slippagePercent),
        signal,
      })
    },
    enabled:
      !!firstLegModule &&
      !!fromTokenId &&
      !!toTokenId &&
      !!fromAddress &&
      !!toAddress &&
      !!fromAmount &&
      swapView === "confirm" &&
      isReady &&
      !approval.isChecking &&
      !needsApproval &&
      (fromToken?.platform !== "polkadot" || !!sapi) &&
      (fromToken?.platform !== "solana" || !!solanaRpc),
    retry: false,
  })

  const transaction = exchangeAndTransactionQuery.data?.leg.transaction ?? null
  const exchangeError = exchangeAndTransactionQuery.error
  // Use !data && !error (instead of TanStack's .isLoading) so we stay "loading" during the brief
  // gap between approval completing and the exchange query starting to fetch, preventing button flicker.
  // Gate on !needsApproval so we report false while the query is intentionally disabled during the approval phase.
  const isExchangeLoading = !needsApproval && !exchangeAndTransactionQuery.data && !exchangeError

  const swapRequest = transaction?.platform === "ethereum" ? transaction.transaction : undefined
  const swapEthTx = useEthTransaction(
    swapRequest,
    fromToken?.networkId,
    false,
    false,
    nonceAfter(minedApproval, swapRequest?.from ?? undefined, fromToken?.networkId)
  )

  const built = exchangeAndTransactionQuery.data
  const txInfo = built?.leg.txInfo

  const substrateFee = useGetFeeEstimate({
    sapi,
    payload:
      !needsApproval && transaction?.platform === "polkadot" ? transaction.payload : undefined,
  })

  const fromAccount = useAccountByAddress(fromAddress)
  const shield = useLegMevShield({
    leg: selectedQuote?.legs[0],
    account: fromAccount,
    sapi,
    payload: transaction?.platform === "polkadot" ? transaction.payload : undefined,
  })

  const solanaFee = useGetSolanaFeeEstimate({
    networkId: fromToken?.platform === "solana" ? fromToken.networkId : null,
    transaction:
      !needsApproval && transaction?.platform === "solana" ? transaction.transaction : undefined,
  })

  const swapTx = useMemo<TxSubmitButtonTransaction | null>(() => {
    if (!transaction || !txInfo) return null

    switch (transaction.platform) {
      case "ethereum":
        if (!fromToken?.networkId || !swapEthTx.transaction) return null
        return {
          platform: "ethereum",
          networkId: fromToken.networkId,
          payload: swapEthTx.transaction,
          txInfo: withPricing(txInfo, {
            priority: swapEthTx.priority,
            txDetails: swapEthTx.txDetails,
          }),
        }
      case "polkadot":
        return {
          platform: "polkadot",
          payload: transaction.payload,
          txMetadata: transaction.txMetadata,
          txInfo,
          mode: shield.txMode,
        }
      case "solana":
        if (!fromToken?.networkId) return null
        return {
          platform: "solana",
          networkId: fromToken.networkId,
          payload: transaction.transaction,
          txInfo,
        }
      default:
        return null
    }
  }, [
    fromToken?.networkId,
    shield.txMode,
    swapEthTx.priority,
    swapEthTx.transaction,
    swapEthTx.txDetails,
    transaction,
    txInfo,
  ])

  const onSwapSubmitted = useSwapPostSubmit({
    fromNetworkId: fromToken?.networkId,
    toNetworkId: toToken?.networkId,
    toTokenId,
    txInfo,
    gotoSubmitted,
  })

  const isInsufficientBalance = useMemo(() => {
    if (!fromBalance?.transferable.planck || !fromAmount) return undefined
    return fromAmount > fromBalance.transferable.planck
  }, [fromAmount, fromBalance?.transferable.planck])

  const activeTransaction: SwapModuleTransaction | null = useMemo(() => {
    if (needsApproval && approval.approveTx)
      return { platform: "ethereum", transaction: approval.approveTx }
    return transaction
  }, [approval.approveTx, needsApproval, transaction])

  // covers the approval as well as the swap itself, as both are provider-supplied
  const riskAnalysisEth = useEvmTransactionRiskAnalysis({
    networkId: fromToken?.platform === "ethereum" ? fromToken.networkId : undefined,
    tx: activeTransaction?.platform === "ethereum" ? activeTransaction.transaction : undefined,
    disableCriticalPane: true,
    subjectId: needsApproval && approval.approveTx ? "approval" : "swap",
  })

  const serializedSolTx = useMemo(
    () =>
      activeTransaction?.platform === "solana"
        ? serializeTransaction(activeTransaction.transaction)
        : null,
    [activeTransaction]
  )

  const riskAnalysisSol = useSolTransactionRiskAnalysis({
    from: fromAddress,
    networkId: fromToken?.platform === "solana" ? fromToken.networkId : null,
    tx: serializedSolTx,
    disableCriticalPane: true,
  })

  const riskAnalysis =
    fromToken?.platform === "ethereum"
      ? riskAnalysisEth
      : fromToken?.platform === "solana"
        ? riskAnalysisSol
        : undefined

  const activeFeeTokenId = fromNetwork?.nativeTokenId
  const feeToken = useToken(activeFeeTokenId ?? undefined)
  const activeEthTx = needsApproval ? approvalEthTx : swapEthTx

  const feePlanck = useMemo((): bigint | null => {
    if (!activeTransaction) return null

    switch (activeTransaction.platform) {
      case "ethereum":
        return (needsApproval ? approvalEthTx.txDetails : swapEthTx.txDetails)?.estimatedFee ?? null
      case "polkadot":
        return typeof substrateFee.data === "bigint" && shield.feePlanck !== null
          ? substrateFee.data + shield.feePlanck
          : null
      case "solana": {
        if (solanaFee.data === null || solanaFee.data === undefined) return null
        // Network fee from `getFeeForMessage` only covers signature/priority
        // costs — it does NOT include lamports the payer must front for
        // rent-exempt account creation (e.g. destination ATA on SPL transfers).
        // We bound the required SOL by the larger of two estimates:
        //  - networkPath: getFeeForMessage + a conservative ATA rent when
        //    swapping FROM an SPL token (matches pre-PR behaviour).
        //  - quoteNativeBuffer: LI.FI's per-route gas/rent cost, populated when
        //    swapping FROM the native token. Covers SOL→SPL routes that create
        //    a destination ATA (rent paid by signer), which getFeeForMessage
        //    omits. Note: this includes rent (recoverable on account close),
        //    not just fee — accepted trade-off to keep users from submitting
        //    txs that fail on-chain due to insufficient lamports.
        const isSplToken = fromToken?.platform === "solana" && fromToken.type !== "sol-native"
        const ataRent = isSplToken ? 2_039_280n : 0n
        const networkPath = solanaFee.data + ataRent
        const quoteNativeBuffer = BigInt(selectedQuote?.maxNativeTokenGasBuffer ?? "0")
        return networkPath > quoteNativeBuffer ? networkPath : quoteNativeBuffer
      }
      default:
        return null
    }
  }, [
    activeTransaction,
    approvalEthTx.txDetails,
    fromToken,
    needsApproval,
    selectedQuote?.maxNativeTokenGasBuffer,
    shield.feePlanck,
    solanaFee.data,
    substrateFee.data,
    swapEthTx.txDetails,
  ])

  const isFeeLoading = useMemo(() => {
    if (!activeTransaction) return isExchangeLoading
    switch (activeTransaction.platform) {
      case "ethereum":
        return (needsApproval ? approvalEthTx.isLoading : swapEthTx.isLoading) || isExchangeLoading
      case "polkadot":
        return substrateFee.isLoading || shield.isFeeLoading || isExchangeLoading
      case "solana":
        return solanaFee.isLoading || isExchangeLoading
      default:
        return isExchangeLoading
    }
  }, [
    activeTransaction,
    approvalEthTx.isLoading,
    isExchangeLoading,
    needsApproval,
    shield.isFeeLoading,
    solanaFee.isLoading,
    substrateFee.isLoading,
    swapEthTx.isLoading,
  ])

  const hasFeeError = useMemo(() => {
    if (!activeTransaction) return Boolean(exchangeError)
    switch (activeTransaction.platform) {
      case "ethereum": {
        if (exchangeError) return true
        const ethError = needsApproval ? approvalEthTx.error : swapEthTx.error
        if (!ethError) return false
        return !(needsApproval ? approvalEthTx.txDetails : swapEthTx.txDetails)
      }
      case "polkadot":
        return Boolean(substrateFee.error || shield.feeError || exchangeError)
      case "solana":
        return Boolean(solanaFee.error || exchangeError)
      default:
        return Boolean(exchangeError)
    }
  }, [
    activeTransaction,
    approvalEthTx.error,
    approvalEthTx.txDetails,
    exchangeError,
    needsApproval,
    shield.feeError,
    solanaFee.error,
    substrateFee.error,
    swapEthTx.error,
    swapEthTx.txDetails,
  ])

  const swapFees = useMemo(
    () =>
      built
        ? [...built.leg.fees, ...built.quote.legs.slice(1).flatMap((leg) => leg.fees)]
        : (selectedQuote?.fees ?? []),
    [built, selectedQuote]
  )

  const feesPaidOnTop = useMemo((): QuoteFee[] | null => {
    if (!selectedQuote || (!needsApproval && isFeeLoading)) return null
    const [firstLeg, ...laterLegs] = selectedQuote.legs
    const firstLegGas: QuoteFee[] =
      !needsApproval && !hasFeeError && feeToken && feePlanck !== null
        ? [
            {
              name: feeToken.symbol,
              tokenId: feeToken.id,
              amount: BigNumber(planckToTokens(feePlanck.toString(), feeToken.decimals)),
              gas: true,
            },
          ]
        : firstLeg.fees.filter((fee) => fee.gas)
    if (!firstLegGas.length) return null
    return [
      ...firstLegGas,
      ...(built?.leg.fees ?? firstLeg.fees).filter((fee) => fee.additional && !fee.gas),
      ...laterLegs.flatMap((leg) => leg.fees.filter(isPaidOnTop)),
    ]
  }, [built, feePlanck, feeToken, hasFeeError, isFeeLoading, needsApproval, selectedQuote])
  const valueAfterFees = useValueAfterFees(
    toTokenId ?? undefined,
    selectedQuote?.outputAmountBN,
    feesPaidOnTop
  )

  // the swap draws the additional fees, so an approval is only worth paying for if they are covered too
  const additionalFeePlanck = useMemo(() => {
    if (!feeToken) return 0n
    return getAdditionalFeePlanck(swapFees, feeToken.id, feeToken.decimals)
  }, [swapFees, feeToken])

  const feeBalanceCheck = useFeeBalanceCheck({
    fromAddress,
    feeTokenId: activeFeeTokenId,
    feePlanck: feePlanck === null ? null : feePlanck + additionalFeePlanck,
    isFeeLoading,
    fromTokenId,
    fromAmount,
  })

  const quoteAsBuilt = useMemo((): BaseQuote | null => {
    if (!built) return selectedQuote ?? null
    const [firstLeg, ...laterLegs] = built.quote.legs
    return { ...built.quote, legs: [{ ...firstLeg, fees: built.leg.fees }, ...laterLegs] }
  }, [built, selectedQuote])
  const laterLegHoldings = useHoldings(quoteAsBuilt ? getLaterLegHoldingKeys(quoteAsBuilt) : [])
  const laterLegShortfall = useMemo(() => {
    if (!quoteAsBuilt || !laterLegHoldings) return null
    const firstLegGas =
      activeFeeTokenId && feePlanck !== null
        ? { tokenId: activeFeeTokenId, planck: feePlanck }
        : null
    return getShortfall(quoteAsBuilt, laterLegHoldings, firstLegGas)
  }, [quoteAsBuilt, laterLegHoldings, activeFeeTokenId, feePlanck])
  const isLaterLegBalanceLoading = laterLegHoldings === null

  const legs = useMemo(() => selectedQuote?.legs ?? [], [selectedQuote])
  // a stake with no validator quotes but cannot be built: say so before anything is signed
  const isValidatorMissing = legs.some(
    (leg) => parseDTaoLeg(leg.fromTokenId, leg.toTokenId)?.hotkey === null
  )

  const swapError = useMemo<SwapConfirmError | null>(() => {
    // 1. Balance errors — most actionable for the user
    if (isInsufficientBalance === true && fromTokenId) {
      return { type: "insufficient-swap-balance", tokenId: fromTokenId }
    }
    if (feeBalanceCheck.status === "insufficient" && feeBalanceCheck.feeTokenId) {
      return {
        type: "insufficient-fee-balance",
        feeTokenId: feeBalanceCheck.feeTokenId,
        required: feeBalanceCheck.required ?? 0n,
        available: feeBalanceCheck.available ?? 0n,
      }
    }
    if (laterLegShortfall) {
      return {
        type: "insufficient-fee-balance",
        feeTokenId: laterLegShortfall.tokenId,
        required: laterLegShortfall.required,
        available: laterLegShortfall.available,
      }
    }

    // 2. Exchange / transaction crafting errors
    if (isValidatorMissing)
      return { type: "transaction-craft-error", message: t("Select a validator") }
    if (exchangeError) return classifySwapError(exchangeError)

    // 3. Fee estimation / simulation errors (only relevant when not in approval phase)
    if (needsApproval)
      return approvalEthTx.errorDetails
        ? classifyFeeEstimationError(new Error(approvalEthTx.errorDetails))
        : null
    if (swapEthTx.error) return classifyFeeEstimationError(new Error(swapEthTx.error))
    if (substrateFee.error) return classifyFeeEstimationError(substrateFee.error)
    if (solanaFee.error) return classifyFeeEstimationError(solanaFee.error)

    return null
  }, [
    isInsufficientBalance,
    fromTokenId,
    feeBalanceCheck,
    laterLegShortfall,
    isValidatorMissing,
    t,
    exchangeError,
    needsApproval,
    approvalEthTx.errorDetails,
    swapEthTx.error,
    substrateFee.error,
    solanaFee.error,
  ])

  const errorFeeToken = useToken(
    swapError?.type === "insufficient-fee-balance" ? swapError.feeTokenId : undefined
  )
  const errorFeeNetwork = useNetworkById(errorFeeToken?.networkId)
  const errorFeeNetworkName =
    errorFeeToken && errorFeeToken.networkId !== fromNetwork?.id ? errorFeeNetwork?.name : undefined

  const errorMessage = useMemo<string | null>(() => {
    if (!swapError) return null
    return getSwapErrorMessage(swapError, t, {
      tokenSymbol: fromToken?.symbol,
      feeTokenSymbol: errorFeeToken?.symbol,
      feeNetworkName: errorFeeNetworkName,
    })
  }, [swapError, t, fromToken?.symbol, errorFeeToken?.symbol, errorFeeNetworkName])

  useErrorShown({ shown: swapError?.type, surface: "alert", category: classifyError(swapError) })

  const toNetwork = useNetworkById(toToken?.networkId)
  const fromTokenRates = useTokenRates(fromTokenId ?? undefined)
  const feeTokenRates = useTokenRates(activeFeeTokenId ?? undefined)
  const swapReport = useMemo(() => {
    const signer = fromAccount && signerOf(fromAccount.type)
    if (!protocol || !fromToken || !toToken || !signer) return null
    const usdOf = (
      planck: bigint | string | null,
      decimals: number,
      rates: typeof feeTokenRates
    ) => (planck === null ? null : new BalanceFormatter(planck, decimals, rates).fiat("usd"))
    return {
      protocol,
      platform: fromToken.platform,
      from_network_id: networkIdForAnalytics(fromNetwork),
      to_network_id: networkIdForAnalytics(toNetwork),
      from_symbol: tokenSymbolForAnalytics(fromToken),
      to_symbol: tokenSymbolForAnalytics(toToken),
      signer,
      cross_chain: fromToken.networkId !== toToken.networkId,
      usd_bucket: toAmountBucket(usdOf(fromAmount, fromToken.decimals, fromTokenRates)),
      fee_usd_bucket: toAmountBucket(
        feeToken ? usdOf(feePlanck, feeToken.decimals, feeTokenRates) : null
      ),
      slippage_percent: supportsSlippage ? toSlippagePercent(slippagePercent) : null,
      slippage_is_default: supportsSlippage ? slippagePercent === SWAP_SLIPPAGE_DEFAULT : null,
      quote_count: sortedQuotes.length,
      ...getSwapRouteReport({
        sortedQuotes,
        selectedQuote,
        submittedRoute: selectedQuote,
        isQuotePicked,
      }),
      used_max: fromAmount === fromBalance?.transferable.planck,
      reversed,
      leg_count: selectedQuote?.legs.length ?? 1,
    }
  }, [
    feePlanck,
    feeToken,
    feeTokenRates,
    fromAccount,
    fromAmount,
    fromBalance,
    fromNetwork,
    fromToken,
    fromTokenRates,
    isQuotePicked,
    protocol,
    reversed,
    selectedQuote,
    slippagePercent,
    sortedQuotes,
    supportsSlippage,
    toNetwork,
    toToken,
  ])

  const handleSwapSubmitted = useCallback(
    (hash: string) => {
      if (swapReport) flows.swap.submitted({ ...swapReport, transactionId: hash })
      if (built && built.quote.legs.length > 1 && fromAmount)
        startRun(built.quote, toSlippageDecimal(slippagePercent), {
          hash: hash as Hex,
          input: fromAmount,
        })
      onSwapSubmitted(hash)
    },
    [built, fromAmount, onSwapSubmitted, slippagePercent, startRun, swapReport]
  )

  const onSwapFailed = useCallback(
    (cause: unknown) => {
      setSignFailure(getErrorMessage(cause, t("Failed to submit")))
      if (protocol) flows.swap.failed(cause, { protocol, phase: "submit" })
    },
    [protocol, t]
  )

  const isDisabled = useMemo(
    () =>
      !isReady ||
      !toAmount ||
      toAmount === 0n ||
      !fromAddress ||
      !toAddress ||
      isInsufficientBalance !== false ||
      feeBalanceCheck.status === "insufficient" ||
      feeBalanceCheck.status === "loading" ||
      isLaterLegBalanceLoading ||
      isExchangeLoading ||
      !isQuoteDataCurrent ||
      !swapTx ||
      !!swapError,
    [
      fromAddress,
      isExchangeLoading,
      isQuoteDataCurrent,
      isInsufficientBalance,
      feeBalanceCheck.status,
      isLaterLegBalanceLoading,
      isReady,
      swapTx,
      toAddress,
      toAmount,
      swapError,
    ]
  )

  const isRouteUnbuildable = swapError?.type === "route-unbuildable"
  const isBuildFailed =
    !!exchangeError && (swapError?.type === "transaction-craft-error" || isRouteUnbuildable)
  const chooseAnotherQuote = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["swap-quote", selectedQuote?.protocol] })
    setApprovalHash(null)
    setSwapView("form")
  }, [queryClient, selectedQuote?.protocol, setApprovalHash, setSwapView])
  const legFailure = signFailure ?? (isBuildFailed && errorMessage ? errorMessage : undefined)

  const ctx = useSwapTxContext()
  const approvalChecks = useMemo(() => legs.map((leg) => ({ leg, enabled: true })), [legs])
  const laterLegApprovals = useLaterLegApprovals(approvalChecks)

  const cards = legs.length
    ? withBlockingError(
        swapTxCards(
          swapQuoteTxFacts(ctx, {
            fromTokenId: legs[0].fromTokenId,
            legCount: legs.length,
            approval,
            approvalsNeeded: laterLegApprovals,
            failure: needsApproval ? undefined : legFailure,
          })
        ),
        errorMessage
      )
    : []
  const isApprovalActive = activeSwapTxKey(cards) === "approval-0"

  const provider = useMemo<SwapTxProvider | undefined>(
    () =>
      selectedQuote
        ? {
            name: selectedQuote.providerName,
            logo: selectedQuote.providerLogo,
            note: selectedQuote.note,
            notice: selectedQuote.notice,
          }
        : undefined,
    [selectedQuote]
  )
  const providerLeg = Math.max(
    0,
    legs.findIndex((leg) => leg.protocol === selectedQuote?.protocol)
  )
  const signedCardKey = needsApproval ? "approval-0" : "leg-0"
  const approvalNote = approval.needsRevoke
    ? t(
        "This token requires the existing approval to be revoked before a new one can be set. You will need to approve again after revoking."
      )
    : t("This token requires approval before it can be swapped.")

  // a lone dTAO swap shows its details as flat cards, like TaoDashboard
  const isSingleDTaoSwap =
    cards.length === 1 && !!legs[0] && !!parseDTaoLeg(legs[0].fromTokenId, legs[0].toTokenId)

  const renderBody = (card: SwapTxCardModel) => {
    const leg = legs[card.leg]
    const dTao = parseDTaoLeg(leg.fromTokenId, leg.toTokenId)
    const isSigned = card.key === signedCardKey
    const isRetried = isSigned && card.status === "failed"
    const feeRows =
      card.hash && !isRetried ? (
        <SwapTxSentFeeRows hash={card.hash} networkId={networkIdFromTokenId(leg.fromTokenId)} />
      ) : isSigned ? (
        <SwapTxFeeRows
          address={fromAddress}
          feeTokenId={activeFeeTokenId}
          feePlanck={feePlanck}
          isLoading={isFeeLoading}
          hasError={hasFeeError}
          ethTx={fromToken?.platform === "ethereum" ? activeEthTx : undefined}
          isPriorityLocked={approval.isPending}
          containerId={containerId}
          label={dTao ? t("Estimated Fee") : undefined}
        />
      ) : null
    const riskRow = isSigned ? <SwapRiskRow /> : null

    if (card.kind === "approval") {
      const firstAmount = card.leg === 0 && needsApproval ? approval.amount : undefined
      return (
        <SwapApprovalDetails
          tokenId={leg.fromTokenId}
          amount={firstAmount ?? leg.inputAmount}
          fee={feeRows}
          note={firstAmount === undefined ? undefined : approvalNote}
        >
          {riskRow}
        </SwapApprovalDetails>
      )
    }

    const isFirstLeg = card.leg === 0
    const legProvider = card.leg === providerLeg ? provider : undefined
    const legFees = isFirstLeg ? (exchangeAndTransactionQuery.data?.leg.fees ?? leg.fees) : leg.fees
    const slippageRow =
      supportsSlippage && leg.protocol === selectedQuote?.protocol ? (
        <SwapSlippageRow
          percent={slippagePercent}
          onEdit={slippageDrawer.open}
          pill={isSingleDTaoSwap}
        />
      ) : null

    if (dTao)
      return (
        <BittensorLegDetails
          leg={leg}
          dTao={dTao}
          fees={legFees}
          feesLoading={isFirstLeg && isExchangeLoading}
          provider={legProvider}
          shield={isFirstLeg && !card.hash ? shield : undefined}
          canPickValidator={!card.hash}
          feeRows={feeRows}
          slippageRow={slippageRow}
          containerId={containerId}
          layout={isSingleDTaoSwap ? "cards" : "rows"}
        >
          {riskRow}
        </BittensorLegDetails>
      )

    return (
      <SwapLegDetails
        leg={leg}
        fees={legFees}
        feesLoading={isFirstLeg && isExchangeLoading}
        provider={legProvider}
      >
        {slippageRow}
        {feeRows}
        <SwapOtherFees fees={legFees} isLoading={isFirstLeg && isExchangeLoading} />
        {riskRow}
      </SwapLegDetails>
    )
  }

  const footer = isApprovalActive ? (
    <SwapTxSubmitButton
      containerId={containerId}
      tx={approval.tx}
      label={
        approval.needsRevoke
          ? t("Revoke Approval")
          : t("Approve {{symbol}}", { symbol: fromToken?.symbol ?? "" })
      }
      isRetry={!!approval.failure}
      isFinalStep={false}
      onSubmit={approval.onSubmit}
      onError={approval.onError}
      disabled={
        !isReady ||
        !approval.tx ||
        !!approvalEthTx.errorDetails ||
        feeBalanceCheck.status === "insufficient" ||
        feeBalanceCheck.status === "loading" ||
        isLaterLegBalanceLoading ||
        !!laterLegShortfall ||
        isValidatorMissing
      }
      isProcessing={approval.isPending}
    />
  ) : isRouteUnbuildable ? (
    <Button color="orange" fullWidth onClick={chooseAnotherQuote}>
      {t("Choose another quote")}
    </Button>
  ) : isBuildFailed ? (
    <Button color="orange" fullWidth onClick={() => exchangeAndTransactionQuery.refetch()}>
      {t("Try again")}
    </Button>
  ) : (
    <SwapTxSubmitButton
      containerId={containerId}
      tx={swapTx}
      label={t("Confirm Swap")}
      isRetry={!!signFailure}
      onSubmit={handleSwapSubmitted}
      onError={onSwapFailed}
      disabled={isDisabled}
      isProcessing={isExchangeLoading && !!approval.hash}
    />
  )

  return (
    <RiskAnalysisProvider riskAnalysis={riskAnalysis} containerId={containerId}>
      <SwapTxLayout footer={footer}>
        {children}
        {legs[1] ? <SwapRunNotice secondLeg={legs[1]} /> : null}
        {isSingleDTaoSwap ? (
          <>
            {renderBody(cards[0])}
            <SwapTxCardError error={cards[0].error} />
          </>
        ) : (
          <SwapTxCards cards={cards} legs={legs} renderBody={renderBody} />
        )}
        {valueAfterFees ? <SwapValueAfterFeesRow net={valueAfterFees.net} /> : null}
      </SwapTxLayout>
      {supportsSlippage ? (
        <SwapSlippageDrawer
          containerId={containerId}
          isOpen={slippageDrawer.isOpen}
          onClose={slippageDrawer.close}
        />
      ) : null}
    </RiskAnalysisProvider>
  )
}
