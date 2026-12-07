import { classifyError } from "@common/analytics/errorCategory"
import { ETH_ERROR_EIP1474_METHOD_NOT_FOUND } from "@common/EthProviderRpcError"
import { getHumanReadableErrorMessage } from "@core/domains/ethereum/errors"
import {
  getGasLimit,
  getGasSettingsEip1559,
  getTotalFeesFromGasSettings,
  normalizeTransactionFeeModel,
  prepareTransaction,
  serializeTransactionRequest,
} from "@core/domains/ethereum/helpers"
import type {
  EthGasSettings,
  EthGasSettingsEip1559,
  EthGasSettingsLegacy,
} from "@core/domains/ethereum/types"
import type {
  EthPriorityOptionName,
  EthPriorityOptionNameEip1559,
  EthPriorityOptionNameLegacy,
  EthTransactionDetails,
  GasSettingsByPriority,
} from "@core/domains/signing/types"
import type { EthNetworkId } from "@talismn/chaindata-provider"
import { BigMath, isBigInt, isNotNil } from "@talismn/util"
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@ui/api"
import { usePublicClient } from "@ui/domains/Ethereum/usePublicClient"
import { useNetworkById } from "@ui/state/chaindata"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { encodeFunctionData, type PublicClient, type TransactionRequest } from "viem"
import { NativeBalanceError } from "./getNativeBalanceError"
import { useEthEstimateL1DataFee } from "./useEthEstimateL1DataFee"
import { useIsValidEthTransaction } from "./useIsValidEthTransaction"
import { decodeEvmTransaction } from "./util/decodeEvmTransaction"
import { type FeeHistoryAnalysis, getFeeHistoryAnalysis } from "./util/getFeeHistoryAnalysis"

// gasPrice isn't reliable on polygon & mumbai, see https://github.com/ethers-io/ethers.js/issues/2828#issuecomment-1283014250
const UNRELIABLE_GASPRICE_NETWORK_IDS = [137, 80001]

const useNonce = (
  address: `0x${string}` | undefined,
  evmNetworkId: EthNetworkId | undefined,
  forcedValue?: number,
  minValue?: number
) => {
  const { data, ...rest } = useQuery({
    queryKey: ["useNonce", address, evmNetworkId, forcedValue],
    queryFn: () => {
      if (forcedValue !== undefined) return forcedValue
      return address && evmNetworkId ? api.ethGetTransactionsCount(address, evmNetworkId) : null
    },
  })

  const fetched = data ?? undefined
  const nonce =
    fetched !== undefined && minValue !== undefined ? Math.max(fetched, minValue) : fetched
  return { nonce: forcedValue ?? nonce, ...rest }
}

// the nonce is fetched once per address & network and cached for as long as the consuming
// component stays mounted. Flows that submit several transactions from the same screen must
// invalidate it after each confirmation, or the next transaction is prepared with a spent nonce.
export const invalidateNonceQueries = (
  queryClient: QueryClient,
  account?: { address: string | undefined; networkId: EthNetworkId }
) =>
  queryClient.invalidateQueries({
    queryKey: account ? ["useNonce", account.address, account.networkId] : ["useNonce"],
  })

// TODO : could be skipped for networks that we know already support it, but need to keep checking for legacy network in case they upgrade
const useHasEip1559Support = (publicClient: PublicClient | undefined) => {
  const evmNetwork = useNetworkById(publicClient?.chain?.id?.toString(), "ethereum")

  const { data, ...rest } = useQuery({
    queryKey: ["useHasEip1559Support", publicClient?.chain?.id, evmNetwork?.id],
    queryFn: async () => {
      if (!publicClient) return null
      if (evmNetwork?.feeType) return evmNetwork.feeType === "eip-1559"
      if (evmNetwork?.preserveGasEstimate) return false

      try {
        const {
          baseFeePerGas: [baseFee],
        } = await publicClient.getFeeHistory({ blockCount: 1, rewardPercentiles: [] })
        return baseFee > 0n
      } catch (err) {
        // TODO check that feeHistory returns -32601 when method doesn't exist
        const error = err as Error & { code?: number }
        if (error.code === ETH_ERROR_EIP1474_METHOD_NOT_FOUND) return false

        // edge case identified on Scroll network: viem's getFeeHistory method crashes as the rpc response doesn't match expected data type
        // error message: "Cannot convert null to a BigInt"
        if (error.name === "TypeError") return false

        // ⚠️ some networks (ex ACALA EVM) dont return a specific error code when the method doesn't exist, causing false positive
        // though we still need to throw because in most case, its a connection related error
        // => For Acala EVM, we worked around this by checking the preserveGasEstimate flag above

        throw err
      }
    },
    refetchInterval: false,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    enabled: !!publicClient,
  })

  return { hasEip1559Support: data ?? undefined, ...rest }
}

const estimateGas = async (publicClient: PublicClient, tx: TransactionRequest) => {
  try {
    // estimate gas without any gas or nonce related setting to prevent rpc from validating these
    const { from: account, to, value, data } = tx
    return await publicClient.estimateGas({ account, to, value, data })
  } catch (err) {
    const error = err as Error
    // error message here isn't appropriate. ex: "Cannot convert undefined to a BigInt"
    if (error.name === "EstimateGasExecutionError")
      throw new Error("Gas estimation failed. The transaction might be invalid.")
    else throw error
  }
}

const useBlockFeeData = (
  publicClient: PublicClient | undefined,
  tx: TransactionRequest | undefined,
  withFeeOptions: boolean | undefined
) => {
  const { data, ...rest } = useQuery({
    queryKey: [
      "useBlockFeeData",
      publicClient?.chain?.id,
      tx && serializeTransactionRequest(tx),
      withFeeOptions,
    ],
    queryFn: async () => {
      if (!publicClient?.chain?.id || !tx) return null

      const [
        gasPrice,
        { gasLimit: blockGasLimit, baseFeePerGas, gasUsed },
        feeHistoryAnalysis,
        estimatedGas,
        minimumMaxPriorityFeePerGas,
      ] = await Promise.all([
        publicClient.getGasPrice(),
        publicClient.getBlock(),
        withFeeOptions ? getFeeHistoryAnalysis(publicClient) : undefined,
        // estimate gas may change over time for contract calls, so we need to refresh it every time we prepare the tx to prevent an invalid transaction
        estimateGas(publicClient, tx),
        // publicClient.estimateMaxPriorityFeePerGas() requests eth_maxPriorityFeePerGas method which is not available on all networks
        // and fallbacks to gasPrice - baseFee if not available
        withFeeOptions ? publicClient.estimateMaxPriorityFeePerGas() : 0n,
      ])

      let adjustedFeeHistoryAnalysis = feeHistoryAnalysis
      if (feeHistoryAnalysis && !UNRELIABLE_GASPRICE_NETWORK_IDS.includes(publicClient.chain.id)) {
        // clone to avoid mutating the object returned by getFeeHistoryAnalysis
        adjustedFeeHistoryAnalysis = {
          ...feeHistoryAnalysis,
          maxPriorityPerGasOptions: { ...feeHistoryAnalysis.maxPriorityPerGasOptions },
        }

        if (!adjustedFeeHistoryAnalysis.isValid) {
          // network inactive: use minimumMaxPriorityFeePerGas for all options
          adjustedFeeHistoryAnalysis.maxPriorityPerGasOptions.low = minimumMaxPriorityFeePerGas
          adjustedFeeHistoryAnalysis.maxPriorityPerGasOptions.medium = minimumMaxPriorityFeePerGas
          adjustedFeeHistoryAnalysis.maxPriorityPerGasOptions.high = minimumMaxPriorityFeePerGas
        } else {
          // use eth_maxPriorityFeePerGas as floor for all tiers to prevent underpricing
          const { maxPriorityPerGasOptions } = adjustedFeeHistoryAnalysis
          if (maxPriorityPerGasOptions.low < minimumMaxPriorityFeePerGas)
            maxPriorityPerGasOptions.low = minimumMaxPriorityFeePerGas
          if (maxPriorityPerGasOptions.medium < minimumMaxPriorityFeePerGas)
            maxPriorityPerGasOptions.medium = minimumMaxPriorityFeePerGas
          if (maxPriorityPerGasOptions.high < minimumMaxPriorityFeePerGas)
            maxPriorityPerGasOptions.high = minimumMaxPriorityFeePerGas
        }
      }

      const networkUsage = Number((gasUsed * 100n) / blockGasLimit) / 100

      const [firstBaseFee, ...otherBaseFees] = [
        feeHistoryAnalysis?.nextBaseFee,
        baseFeePerGas,
      ].filter(isNotNil)

      return {
        estimatedGas,
        gasPrice,
        baseFeePerGas:
          firstBaseFee !== undefined ? BigMath.max(firstBaseFee, ...otherBaseFees) : 0n,
        blockGasLimit,
        networkUsage,
        feeHistoryAnalysis: adjustedFeeHistoryAnalysis,
      }
    },
    enabled: !!tx && !!publicClient && withFeeOptions !== undefined,
    refetchInterval: 6_000,
    retry: false,
  })

  // while loading, keep returning the previous error to prevent it from blinking on screen
  const [error, setError] = useState(() => rest.error)
  useEffect(() => {
    if (!rest.isLoading) setError(rest.error)
  }, [rest.error, rest.isLoading])

  const allProps = data || {
    estimatedGas: undefined,
    gasPrice: undefined,
    baseFeePerGas: undefined,
    blockGasLimit: undefined,
    networkUsage: undefined,
    feeHistoryAnalysis: undefined,
    blockNumber: undefined,
  }

  return {
    ...allProps,
    ...rest,
    error,
  }
}

const useDecodeEvmTransaction = (
  publicClient: PublicClient | undefined,
  request: TransactionRequest | undefined
) => {
  const queryClient = useQueryClient()
  const [tx, setTx] = useState(() => request)

  // update tx if request changes after first call (send funds)
  useEffect(() => {
    setTx(request)
  }, [request])

  const { data: decodedTx, ...rest } = useQuery({
    // check tx as boolean as it's not pure
    queryKey: [
      "useDecodeEvmTransaction",
      publicClient?.chain?.id,
      tx && serializeTransactionRequest(tx),
    ],
    queryFn: async () => {
      if (!publicClient || !tx) return null
      return await decodeEvmTransaction(publicClient, tx)
    },
    refetchInterval: false,
    refetchOnWindowFocus: false, // prevents error to be cleared when window gets focus
    enabled: !!publicClient && !!tx,
  })

  const updateCallArg = useCallback(
    // biome-ignore lint/suspicious/noExplicitAny: legacy
    async (argName: string, argValue: any) => {
      if (!tx) throw new Error("Missing tx")
      if (!publicClient) throw new Error("Missing publicClient")
      if (!publicClient.chain) throw new Error("Missing publicClient.chain")
      if (!decodedTx?.abi) throw new Error("Missing ABI")
      if (!decodedTx.contractCall) throw new Error("Missing contractCall")

      const { abi, contractCall } = decodedTx
      const { functionName } = contractCall

      const abiCall = abi.find((a) => a.name === functionName)
      if (!abiCall) throw new Error(`ABI for function ${functionName} not found`)
      const argIndex = abiCall.inputs.findIndex((input) => input.name === argName)
      if (argIndex === -1) throw new Error(`arg ${argName} not found in decoded transaction`)

      // biome-ignore lint/suspicious/noExplicitAny: legacy
      const args = [...contractCall.args] as any
      args[argIndex] = argValue

      const newTx = {
        ...tx,
        data: encodeFunctionData({ abi, functionName, args }),
      }

      // prefetch to prevent tx UI from being replaced by shimmer
      await queryClient.prefetchQuery({
        queryKey: [
          "useDecodeEvmTransaction",
          publicClient.chain.id,
          serializeTransactionRequest(newTx),
        ],
        queryFn: () => decodeEvmTransaction(publicClient, newTx),
      })

      setTx(newTx)
    },
    [decodedTx, publicClient, queryClient, tx]
  )

  return { tx, decodedTx, updateCallArg, ...rest }
}

const getEthGasSettingsFromTransaction = (
  tx: TransactionRequest | undefined,
  hasEip1559Support: boolean | undefined,
  estimatedGas: bigint | undefined,
  blockGasLimit: bigint | undefined,
  isContractCall: boolean | undefined = true, // default to worse scenario
  isGasLimitExact = false
) => {
  if (!tx || hasEip1559Support === undefined || !isBigInt(blockGasLimit) || !isBigInt(estimatedGas))
    return undefined

  const { gasPrice, maxFeePerGas, maxPriorityFeePerGas } = tx
  const gas =
    isGasLimitExact && tx.gas
      ? tx.gas
      : getGasLimit(blockGasLimit, estimatedGas, tx, isContractCall)

  if (hasEip1559Support && gas && maxFeePerGas && maxPriorityFeePerGas) {
    return {
      type: "eip1559",
      gas,
      maxFeePerGas,
      maxPriorityFeePerGas,
    } as EthGasSettingsEip1559
  }

  if (!hasEip1559Support && gas && gasPrice) {
    return {
      type: "legacy",
      gas,
      gasPrice,
    } as EthGasSettingsLegacy
  }

  return undefined
}

const useGasSettings = ({
  evmNetworkId,
  hasEip1559Support,
  baseFeePerGas,
  estimatedGas,
  gasPrice,
  blockGasLimit,
  feeHistoryAnalysis,
  priority,
  tx,
  isReplacement,
  isContractCall,
  isGasLimitExact,
}: {
  evmNetworkId: EthNetworkId | undefined
  hasEip1559Support: boolean | undefined
  baseFeePerGas: bigint | null | undefined
  estimatedGas: bigint | null | undefined
  gasPrice: bigint | null | undefined
  blockGasLimit: bigint | null | undefined
  feeHistoryAnalysis: FeeHistoryAnalysis | null | undefined
  priority: EthPriorityOptionName | undefined
  tx: TransactionRequest | undefined
  isReplacement: boolean | undefined
  isContractCall: boolean | undefined
  isGasLimitExact: boolean
}) => {
  const evmNetwork = useNetworkById(evmNetworkId, "ethereum")
  const [customSettings, setCustomSettings] = useState<EthGasSettings>()

  const gasSettingsByPriority: GasSettingsByPriority | undefined = useMemo(() => {
    if (
      hasEip1559Support === undefined ||
      !isBigInt(estimatedGas) ||
      !isBigInt(gasPrice) ||
      !isBigInt(blockGasLimit) ||
      !tx
    )
      return undefined

    const gas =
      isGasLimitExact && tx.gas
        ? tx.gas
        : !evmNetwork || evmNetwork.preserveGasEstimate
          ? estimatedGas // use the gas estimation provided by the chain, it is encoding specific values
          : getGasLimit(blockGasLimit, estimatedGas, tx, isContractCall)
    const suggestedSettings = getEthGasSettingsFromTransaction(
      tx,
      hasEip1559Support,
      estimatedGas,
      blockGasLimit,
      isContractCall,
      isGasLimitExact
    )

    if (hasEip1559Support) {
      if (!feeHistoryAnalysis || !isBigInt(baseFeePerGas)) return undefined

      const mapMaxPriority = { ...feeHistoryAnalysis.maxPriorityPerGasOptions }

      if (isReplacement && tx.maxPriorityFeePerGas !== undefined) {
        // for replacement transactions, ensure that maxPriorityFeePerGas is at least 10% higher than original tx
        const minimumMaxPriorityFeePerGas = (tx.maxPriorityFeePerGas * 110n) / 100n
        if (mapMaxPriority.low < minimumMaxPriorityFeePerGas)
          mapMaxPriority.low = minimumMaxPriorityFeePerGas
        if (mapMaxPriority.medium < minimumMaxPriorityFeePerGas)
          mapMaxPriority.medium = minimumMaxPriorityFeePerGas
        if (mapMaxPriority.high < minimumMaxPriorityFeePerGas)
          mapMaxPriority.high = minimumMaxPriorityFeePerGas
      }

      if (evmNetworkId && evmNetwork?.l2FeeType?.type === "op-stack") {
        // On op stack, transaction requires a priority fee, as low as 1 wei
        if (mapMaxPriority.low === 0n) mapMaxPriority.low = 1n
        if (mapMaxPriority.medium === 0n) mapMaxPriority.medium = 1n
        if (mapMaxPriority.high === 0n) mapMaxPriority.high = 1n
      }

      const low = getGasSettingsEip1559(
        baseFeePerGas,
        mapMaxPriority.low,
        gas,
        feeHistoryAnalysis.isBaseFeeIdle
      )
      const medium = getGasSettingsEip1559(
        baseFeePerGas,
        mapMaxPriority.medium,
        gas,
        feeHistoryAnalysis.isBaseFeeIdle
      )
      const high = getGasSettingsEip1559(
        baseFeePerGas,
        mapMaxPriority.high,
        gas,
        feeHistoryAnalysis.isBaseFeeIdle
      )

      const custom: EthGasSettingsEip1559 =
        customSettings?.type === "eip1559"
          ? customSettings
          : suggestedSettings?.type === "eip1559"
            ? suggestedSettings
            : low

      return {
        type: "eip1559",
        low,
        medium,
        high,
        custom,
      }
    }

    const recommendedSettings: EthGasSettingsLegacy = {
      type: "legacy",
      gas,
      // in some cases (ex: claiming bridged tokens on Polygon zkEVM),
      // 0 is provided by the dapp and has to be used for the tx to succeed
      gasPrice: tx.gasPrice === 0n ? 0n : gasPrice,
    }

    if (isReplacement && tx.gasPrice !== undefined) {
      // for replacement transactions, ensure that maxPriorityFeePerGas is at least 10% higher than original tx
      const minimumGasPrice = (tx.gasPrice * 110n) / 100n
      if (gasPrice < minimumGasPrice) recommendedSettings.gasPrice = minimumGasPrice
    }

    const custom: EthGasSettingsLegacy =
      customSettings?.type === "legacy"
        ? customSettings
        : suggestedSettings?.type === "legacy"
          ? suggestedSettings
          : recommendedSettings

    return {
      type: "legacy",
      recommended: recommendedSettings,
      custom,
    }
  }, [
    hasEip1559Support,
    estimatedGas,
    gasPrice,
    blockGasLimit,
    tx,
    evmNetworkId,
    isContractCall,
    isReplacement,
    customSettings,
    feeHistoryAnalysis,
    baseFeePerGas,
    evmNetwork,
    isGasLimitExact,
  ])

  const gasSettings = useMemo(() => {
    if (gasSettingsByPriority?.type === "eip1559")
      return gasSettingsByPriority[priority as EthPriorityOptionNameEip1559]
    if (gasSettingsByPriority?.type === "legacy")
      return gasSettingsByPriority[priority as EthPriorityOptionNameLegacy]
    return undefined
  }, [gasSettingsByPriority, priority])

  return {
    gasSettingsByPriority,
    gasSettings,
    setCustomSettings,
  }
}

export const useEthTransaction = (
  request: TransactionRequest | undefined,
  evmNetworkId: EthNetworkId | undefined,
  lockTransaction = false,
  isReplacement = false,
  /** the lowest nonce to sign with: one the caller knows is spent may still be next on a lagging RPC node */
  minNonce?: number,
  /**
   * sign with the request's `gas` as given, for a transaction whose value was fitted around that
   * limit: an estimate padded for a contract call could cost more than the sender holds
   */
  isGasLimitExact = false
) => {
  const publicClient = usePublicClient(evmNetworkId)
  const {
    tx,
    decodedTx,
    updateCallArg,
    isLoading: isDecoding,
  } = useDecodeEvmTransaction(publicClient, request)
  const { hasEip1559Support, error: errorEip1559Support } = useHasEip1559Support(publicClient)
  const { nonce, error: nonceError } = useNonce(
    tx?.from as `0x${string}` | undefined,
    evmNetworkId,
    isReplacement ? tx?.nonce : undefined,
    minNonce
  )
  const {
    gasPrice,
    networkUsage,
    baseFeePerGas,
    blockGasLimit,
    feeHistoryAnalysis,
    estimatedGas,
    error: blockFeeDataError,
  } = useBlockFeeData(publicClient, tx, hasEip1559Support)

  const [priority, setPriority] = useState<EthPriorityOptionName>()

  // reset priority in case chain changes
  // ex: from send funds when switching from BSC (legacy) to mainnet (eip1559)
  // biome-ignore lint/correctness/useExhaustiveDependencies: legacy
  useEffect(() => {
    setPriority(undefined)
  }, [evmNetworkId])

  // set default priority based on EIP1559 support
  useEffect(() => {
    if (priority !== undefined || hasEip1559Support === undefined) return
    setPriority(hasEip1559Support ? "medium" : "recommended")
  }, [hasEip1559Support, priority])

  const { gasSettings, setCustomSettings, gasSettingsByPriority } = useGasSettings({
    evmNetworkId,
    tx,
    priority,
    hasEip1559Support,
    baseFeePerGas,
    estimatedGas,
    gasPrice,
    blockGasLimit,
    feeHistoryAnalysis,
    isReplacement,
    isContractCall: decodedTx?.isContractCall,
    isGasLimitExact,
  })

  const liveUpdatingTransaction = useMemo(() => {
    if (!publicClient || !tx || !gasSettings || nonce === undefined) return undefined
    const preparedTransaction = prepareTransaction(tx, gasSettings, nonce)
    return normalizeTransactionFeeModel(preparedTransaction, gasSettings)
  }, [gasSettings, publicClient, tx, nonce])

  // transaction may be locked once sent to hardware device for signing
  const [transaction, setTransaction] = useState(liveUpdatingTransaction)

  useEffect(() => {
    if (!lockTransaction) setTransaction(liveUpdatingTransaction)
  }, [liveUpdatingTransaction, lockTransaction])

  const { data: estimatedL1DataFee, error: l1FeeError } = useEthEstimateL1DataFee(
    publicClient,
    transaction
  )

  // TODO replace this wierd object name with something else... gasInfo ?
  const txDetails = useMemo<EthTransactionDetails | undefined>(() => {
    if (
      !evmNetworkId ||
      !isBigInt(gasPrice) ||
      !isBigInt(estimatedGas) ||
      !isBigInt(estimatedL1DataFee) ||
      !transaction ||
      !gasSettings
    )
      return undefined

    // if eip1559 transaction, wait for baseFee to be available
    if (gasSettings?.type === "eip1559" && !isBigInt(baseFeePerGas)) return undefined

    const { estimatedFee, maxFee } = getTotalFeesFromGasSettings(
      gasSettings,
      estimatedGas,
      baseFeePerGas,
      estimatedL1DataFee
    )

    return {
      evmNetworkId,
      estimatedGas,
      gasPrice,
      baseFeePerGas,
      estimatedFee,
      estimatedL1DataFee,
      maxFee,
      baseFeeTrend: feeHistoryAnalysis?.baseFeeTrend,
    }
  }, [
    baseFeePerGas,
    estimatedGas,
    evmNetworkId,
    feeHistoryAnalysis?.baseFeeTrend,
    gasPrice,
    gasSettings,
    estimatedL1DataFee,
    transaction,
  ])

  // use staleIsValid to prevent disabling approve button each time there is a new block (triggers gas check)
  const { isValid, error: isValidError } = useIsValidEthTransaction(
    publicClient,
    transaction,
    priority,
    isReplacement
  )

  const { t } = useTranslation()
  const { error, errorDetails, errorCategory, nativeBalanceError } = useMemo(() => {
    const anyError = (errorEip1559Support ??
      nonceError ??
      blockFeeDataError ??
      l1FeeError ??
      isValidError) as Error

    const userFriendlyError = getHumanReadableErrorMessage(anyError)

    if (anyError)
      return {
        error: userFriendlyError ?? t("Failed to prepare transaction"),
        errorDetails: anyError.message,
        errorCategory: classifyError(anyError),
        nativeBalanceError: anyError instanceof NativeBalanceError ? anyError : undefined,
      }

    return {
      error: undefined,
      errorDetails: undefined,
      errorCategory: undefined,
      nativeBalanceError: undefined,
    }
  }, [errorEip1559Support, nonceError, blockFeeDataError, l1FeeError, isValidError, t])

  const isLoading = useMemo(
    () => tx && isDecoding && !txDetails && !error,
    [tx, isDecoding, txDetails, error]
  )

  return {
    decodedTx,
    transaction,
    txDetails,
    gasSettings,
    priority,
    setPriority,
    isLoading,
    isValid,
    error,
    errorDetails,
    errorCategory,
    nativeBalanceError,
    networkUsage,
    setCustomSettings,
    gasSettingsByPriority,
    updateCallArg,
  }
}
