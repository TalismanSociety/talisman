import { log } from "@common/log"
import type { SignerPayloadJSON } from "@core/domains/signing/types"
import { Enum } from "@polkadot-api/substrate-bindings"
import { BALANCE_MODULES, type BalanceTransferType } from "@talismn/balances"
import type { ChainConnectorDot } from "@talismn/chain-connectors"
import { type DotNetwork, isTokenDot, type Token } from "@talismn/chaindata-provider"
import type { ScaleApi } from "@talismn/sapi"
import { useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"
import { useSignerPayloadQuery } from "@ui/hooks/sapi/useSignerPayloadQuery"
import { useLockedValue } from "@ui/hooks/useLockedValue"
import { useBalance } from "@ui/state/balances"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { useEffect, useMemo } from "react"
import {
  type RecipientRegistration,
  useRecipientRegistration,
} from "./hooks/useRecipientRegistration"
import { useSubstrateDryRun } from "./hooks/useSubstrateDryRun"
import { useTip } from "./hooks/useTip"

import { getRegistrationDescriptor, type ReceivingRecipient } from "./receivingAddress"
import type { SendFundsTransactionProps } from "./types"
import { useFeeToken } from "./useFeeToken"

export const useSendFundsTransactionDot = ({
  tokenId,
  from,
  to,
  receivingRecipient,
  value,
  sendMax,
  allowReap,
  isLocked,
}: SendFundsTransactionProps) => {
  const token = useToken(tokenId)
  const network = useNetworkById(token?.networkId, "polkadot")
  const balance = useBalance(from as string, tokenId as string)
  const feeToken = useFeeToken(tokenId)
  const tipToken = useToken(network?.nativeTokenId)

  const qTip = useTip(token?.networkId, !isLocked)

  const qSapi = useScaleApi(token?.networkId)

  const qRegistration = useRecipientRegistration(qSapi?.data, receivingRecipient)
  const registrationDeposit =
    qRegistration.data?.status === "unregistered" ? qRegistration.data.deposit : null

  const qPayload = usePayload({
    sapi: qSapi?.data,
    token: token as Token,
    network: network as DotNetwork,
    from: from as string,
    to: to as string,
    value,
    method: sendMax
      ? "all"
      : allowReap && registrationDeposit === null
        ? "allow-death"
        : "keep-alive",
    tip: qTip.data ?? "0",
    receivingRecipient,
    registration: qRegistration.data,
  })

  const qEstimateFee = useEstimateFee({
    sapi: qSapi?.data,
    payload: qPayload.data?.payload,
  })

  const qDryRun = useSubstrateDryRun(qPayload.data?.payload)

  useEffect(() => {
    if (qDryRun.data) log.debug("Dry run result", qDryRun.data)
    if (qDryRun.error) log.error("Dry run error", qDryRun.error)
  }, [qDryRun.data, qDryRun.error])

  const liveMaxAmount = useMemo(() => {
    if (!balance || !isTokenDot(token) || qTip.isLoading) return null

    const tipPlanck = tipToken?.id === token.id ? BigInt(qTip.data ?? "0") : 0n

    switch (token.type) {
      case "substrate-native": {
        if (!qEstimateFee.data) return null
        const registrationReserve =
          registrationDeposit === null
            ? 0n
            : registrationDeposit + BigInt(token.existentialDeposit ?? "0")
        const val =
          balance.transferable.planck -
          BigInt(qEstimateFee.data.partialFee) -
          tipPlanck -
          registrationReserve
        return String(val > 0n ? val : 0n)
      }
      default:
        // dtao conviction-locked stake is intentionally NOT subtracted here: the chain allows
        // transferring it (the lock follows the stake) — the send flow warns instead of blocking
        return balance.transferable.planck?.toString() ?? "0"
    }
  }, [balance, qEstimateFee.data, qTip, tipToken?.id, token, registrationDeposit])

  const maxAmount = useLockedValue(liveMaxAmount, isLocked)

  const liveEstimatedFee = useMemo(
    () => (qEstimateFee.data ? qEstimateFee.data.partialFee.toString() : null),
    [qEstimateFee.data]
  )
  const estimatedFee = useLockedValue(liveEstimatedFee, isLocked)

  const [isLoading, isRefetching, error] = useMemo(() => {
    const queries = [qSapi, qTip, qRegistration, qPayload, qEstimateFee, qDryRun]

    const isLoading = queries.some((q) => q.isLoading)
    const isRefetching = queries.some((q) => q.isRefetching)
    const error = queries.map((q) => q.error).find((err) => !!err)

    return [isLoading, isRefetching, error]
  }, [qTip, qSapi, qRegistration, qPayload, qEstimateFee, qDryRun])

  if (!isTokenDot(token)) return null

  return {
    platform: "polkadot" as const,
    isLoading,
    isRefetching,
    error,

    payload: qPayload.data?.payload,
    shortMetadata: qPayload.data?.shortMetadata,
    dryRun: qDryRun.data,

    maxAmount,
    estimatedFee,
    feeTokenId: feeToken?.id,
    registrationDeposit,

    tip: qTip.data ?? "0",

    isLoadingTip: qTip.isLoading,
    isLoadingMetadata: qSapi.isLoading,
    isLoadingFee: qEstimateFee.isLoading,
    isLoadingDryRun: qDryRun.isLoading,
  }
}

const usePayload = ({
  sapi,
  token,
  network,
  from,
  to,
  value = "0", // default to "0" to force fee estimation
  method,
  tip,
  receivingRecipient,
  registration,
}: {
  sapi: ScaleApi | null | undefined
  token: Token | null | undefined
  network: DotNetwork | null | undefined
  from: string | undefined
  to: string | undefined
  value: string | undefined
  method: BalanceTransferType
  tip: string | undefined
  receivingRecipient: ReceivingRecipient | null | undefined
  registration: RecipientRegistration | null | undefined
}) => {
  return useSignerPayloadQuery({
    sapi,
    queryKey: [
      "callData",
      token?.id,
      network?.id,
      from,
      to,
      value,
      sapi?.id,
      method,
      tip,
      receivingRecipient?.receivingAddress,
      registration?.status,
      registration?.status === "unregistered" ? String(registration.deposit) : null,
    ],
    queryFn: async () => {
      if (!token?.networkId || network?.platform !== "polkadot" || !from || !to || !sapi || !method)
        return null
      if (receivingRecipient && token.type !== "substrate-native")
        throw new Error("Only the network's native token can be sent to a receiving address")
      if (receivingRecipient && !registration) return null

      const mod = BALANCE_MODULES.find((mod) => mod.type === token.type)
      if (mod?.platform !== "polkadot") throw new Error(`Unsupported module type: ${mod?.type}`)

      const callData = await mod.getTransferCallData({
        from,
        to,
        value,
        token,
        metadataRpc: sapi.chain.metadataRpc,
        // ChainConnector is not available on front end.
        // getTransferCallData only uses the send method so we can mimic it safely
        connector: { send: api.subSend } as unknown as ChainConnectorDot,
        type: method,
        config: network.balancesConfig?.[mod.type],
      })

      const decodedCall = sapi.getDecodedCallFromPayload(callData)
      const config = { address: from, tip: tip?.length ? BigInt(tip) : 0n }

      if (!receivingRecipient || !registration)
        return sapi.getExtrinsicPayload(
          decodedCall.pallet,
          decodedCall.method,
          decodedCall.args,
          config
        )

      const descriptor = getRegistrationDescriptor(receivingRecipient)
      const guards =
        registration.status === "registered"
          ? [sapi.getDecodedCall("HashedAccounts", "check_registered", { descriptor })]
          : [
              sapi.getDecodedCall("HashedAccounts", "check_registration_deposit", {
                max_deposit: registration.deposit,
              }),
              sapi.getDecodedCall("HashedAccounts", "register", { descriptor }),
            ]
      const transfer =
        registration.status === "unregistered" && method === "all"
          ? sapi.getDecodedCall("Balances", "transfer_all", {
              dest: Enum("Id", to),
              keep_alive: true,
            })
          : sapi.getDecodedCall(decodedCall.pallet, decodedCall.method, decodedCall.args)

      return sapi.getExtrinsicPayload(
        "Utility",
        "batch_all",
        { calls: [...guards, transfer] },
        config
      )
    },
  })
}

const useEstimateFee = ({
  sapi,
  payload,
}: {
  sapi: ScaleApi | null | undefined
  payload: SignerPayloadJSON | undefined
}) => {
  return useQuery({
    queryKey: ["estimateFee", sapi?.id, payload],
    queryFn: async () => {
      if (!sapi || !payload) return null

      const fee = await sapi.getFeeEstimate(payload)

      return { partialFee: fee.toString(), unsigned: payload }
    },
    refetchInterval: false,
  })
}
