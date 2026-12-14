import { signerOf } from "@common/analytics/transactions"
import { isAccountCompatibleWithNetwork } from "@core/domains/accounts/helpers"
import { BITTENSOR_NETWORK_ID } from "@core/domains/bittensor/exports"
import { type Account, isAccountBittensorPqRotating } from "@core/domains/keyring/exports"
import { subNativeTokenId } from "@talismn/chaindata-provider"
import { isAddressEqual } from "@talismn/crypto"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useGetFeeEstimate } from "@ui/domains/Staking/shared/useGetFeeEstimate"
import { flows, useFlow } from "@ui/hooks/analytics/flows"
import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"
import { useSignerPayloadQuery } from "@ui/hooks/sapi/useSignerPayloadQuery"
import { useAccountByAddress, useAccounts } from "@ui/state/accounts"
import { useBalance, useBalances } from "@ui/state/balances"
import { sortBittensorNetworkIds, useBittensorNetworkIds } from "@ui/state/bittensor"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { provideContext } from "@ui/util/provideContext"
import { useCallback, useMemo, useState } from "react"
import type { Hex } from "viem"

import { getRegisterPayload, getRegistrationDeposit, isHashedAccountsEnabled } from "./registerTx"
import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import {
  useBittensorRegistrationCheck,
  useUnregisteredRotatingAddresses,
} from "./useBittensorRegistration"

type Step = "form" | "follow-up"

const useBittensorRegisterWizardProvider = () => {
  const { args, isOpen } = useBittensorRegisterModal()
  const account = useAccountByAddress(args?.address)
  const descriptor = isAccountBittensorPqRotating(account) ? account.pqDescriptor : null

  const bittensorNetworkIds = useBittensorNetworkIds()
  const networkIds = useMemo(
    () => sortBittensorNetworkIds(bittensorNetworkIds),
    [bittensorNetworkIds]
  )
  const [step, setStep] = useState<Step>("form")
  const [hash, setHash] = useState<Hex | null>(null)
  const [networkId, setNetworkId] = useState(
    () =>
      args?.networkId ??
      (networkIds.includes(BITTENSOR_NETWORK_ID) ? BITTENSOR_NETWORK_ID : networkIds[0])
  )
  const nativeToken = useToken(networkId ? subNativeTokenId(networkId) : null, "substrate-native")
  const {
    registration,
    hasCheckFailed: hasRegistrationCheckFailed,
    isCachedAnswer: isCachedRegistration,
  } = useBittensorRegistrationCheck(account, networkId)

  const network = useNetworkById(networkId)
  const ownedAccounts = useAccounts("owned")
  const payerNetworkIds = useMemo(() => (networkId ? [networkId] : []), [networkId])
  const unregisteredOwnedAddresses = useUnregisteredRotatingAddresses(
    ownedAccounts,
    payerNetworkIds
  )
  const isPayer = useCallback(
    (candidate: Account) =>
      !!network &&
      isAccountCompatibleWithNetwork(network, candidate) &&
      !unregisteredOwnedAddresses.has(candidate.address) &&
      !!account &&
      !isAddressEqual(candidate.address, account.address),
    [account, network, unregisteredOwnedAddresses]
  )
  const payers = useMemo(() => ownedAccounts.filter(isPayer), [ownedAccounts, isPayer])

  const ownedBalances = useBalances("owned")
  const richestPayer = useMemo(() => {
    const transferable = (candidate: Account) =>
      ownedBalances.find({ address: candidate.address, tokenId: nativeToken?.id }).each[0]
        ?.transferable.planck ?? 0n
    return payers.reduce<Account | null>(
      (best, candidate) =>
        !best || transferable(candidate) > transferable(best) ? candidate : best,
      null
    )
  }, [payers, ownedBalances, nativeToken?.id])

  const [selectedPayer, setPayer] = useState<string | null>(null)
  const payerAddress = selectedPayer ?? richestPayer?.address ?? null
  const payer = useAccountByAddress(payerAddress)
  const payerBalance = useBalance(payerAddress, nativeToken?.id)

  const { data: sapi } = useScaleApi(networkId)
  const { data: deposit } = useQuery({
    queryKey: ["bittensorRegistrationDeposit", sapi?.id],
    queryFn: () => (sapi ? getRegistrationDeposit(sapi) : null),
    enabled: !!sapi,
  })
  const { data: registrationFlag, isFetched: isRegistrationFlagRead } = useQuery({
    queryKey: ["bittensorHashedAccountsEnabled", sapi?.id],
    queryFn: () => (sapi ? isHashedAccountsEnabled(sapi) : null),
    enabled: !!sapi,
    refetchInterval: 12_000,
  })
  const isRegistrationClosed = registrationFlag === false

  const {
    data: payloadData,
    isPlaceholderData,
    isLoading: isLoadingPayload,
  } = useSignerPayloadQuery({
    sapi,
    queryKey: [
      "bittensorRegisterPayload",
      sapi?.id,
      payerAddress,
      descriptor,
      String(deposit),
      isRegistrationFlagRead,
      isRegistrationClosed,
    ],
    queryFn: () => {
      if (!sapi || !payerAddress || !descriptor || typeof deposit !== "bigint") return null
      if (!isRegistrationFlagRead || isRegistrationClosed) return null
      return getRegisterPayload({ sapi, payer: payerAddress, descriptor, deposit })
    },
    placeholderData: keepPreviousData,
  })
  const payload = isPlaceholderData ? undefined : payloadData?.payload

  const {
    data: feeEstimateData,
    isLoading,
    isPlaceholderData: isPreviousFeeEstimate,
    error: errorFeeEstimate,
  } = useGetFeeEstimate({ sapi, payload })
  const feeEstimate = isPreviousFeeEstimate ? undefined : feeEstimateData
  const isLoadingFeeEstimate = isLoading || isPreviousFeeEstimate

  const hasEnoughFunds =
    typeof deposit !== "bigint" || typeof feeEstimate !== "bigint" || !payerBalance
      ? null
      : payerBalance.transferable.planck >=
        deposit + feeEstimate + BigInt(nativeToken?.existentialDeposit ?? "0")

  const changeNetwork = useCallback((newNetworkId: string) => {
    setNetworkId(newNetworkId)
    setPayer(null)
  }, [])

  const onSubmitted = useCallback(
    (txHash?: Hex) => {
      if (!txHash) return
      const signer = payer && signerOf(payer.type)
      if (signer) flows.bittensor_registration.submitted({ signer, transactionId: txHash })
      setHash(txHash)
      setStep("follow-up")
    },
    [payer]
  )

  useFlow(flows.bittensor_registration, {
    active: isOpen && !!args,
    entry: args?.entry ?? "portfolio",
    step: step === "form" ? "form" : null,
  })

  return {
    step,
    hash,
    account,
    networkId,
    networkIds,
    nativeToken,
    payers,
    payer,
    isPayer,
    deposit,
    payload,
    txMetadata: isPlaceholderData ? undefined : payloadData?.txMetadata,
    isLoadingPayload,
    feeEstimate,
    isLoadingFeeEstimate,
    errorFeeEstimate,
    hasEnoughFunds,
    canRegister:
      !!hasEnoughFunds &&
      registration === "unregistered" &&
      !hasRegistrationCheckFailed &&
      !isCachedRegistration,
    isAlreadyRegistered: registration === "registered",
    isRegistrationClosed,
    changeNetwork,
    setPayer,
    onSubmitted,
  }
}

export const [BittensorRegisterWizardProvider, useBittensorRegisterWizard] = provideContext(
  useBittensorRegisterWizardProvider
)
