import { Button } from "@ui/components/Button"
import { Modal } from "@ui/components/Modal"
import { PillButton } from "@ui/components/PillButton"
import { SuspenseTracker } from "@ui/components/SuspenseTracker"
import { TokensAndFiat } from "@ui/domains/Asset/TokensAndFiat"
import { NetworkLogo } from "@ui/domains/Networks/NetworkLogo"
import { BittensorModalLayout } from "@ui/domains/Staking/Bittensor/components/BittensorModalLayout"
import { BittensorNetworkPicker } from "@ui/domains/Staking/Bittensor/components/BittensorNetworkPicker"
import { BittensorStakingModalHeader } from "@ui/domains/Staking/Bittensor/components/BittensorStakingModalHeader"
import { BondAccountPicker } from "@ui/domains/Staking/Bond/BondAccountPicker"
import { BondAccountPillButton } from "@ui/domains/Staking/Bond/BondAccountPillButton"
import { StakingAccountDisplay } from "@ui/domains/Staking/shared/StakingAccountDisplay"
import { StakingFeeEstimate } from "@ui/domains/Staking/shared/StakingFeeEstimate"
import { TxProgress } from "@ui/domains/Transactions"
import { SapiSendButton } from "@ui/domains/Transactions/SapiSendButton"
import { flows } from "@ui/hooks/analytics/flows"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { useNetworkById } from "@ui/state/chaindata"
import { cn } from "@ui/util/cn"
import { IS_POPUP } from "@ui/util/constants"
import { type FC, type ReactNode, Suspense, useCallback } from "react"
import { useTranslation } from "react-i18next"

import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import {
  BittensorRegisterWizardProvider,
  useBittensorRegisterWizard,
} from "./useBittensorRegisterWizard"

const CONTAINER_ID = "BittensorRegisterModalContainer"

const Row: FC<{ label: ReactNode; children: ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-16 items-center justify-between gap-4">
    <div className="whitespace-nowrap">{label}</div>
    <div className="overflow-hidden text-body">{children}</div>
  </div>
)

const RegisterForm = () => {
  const { t } = useTranslation()
  const { close } = useBittensorRegisterModal()
  const {
    account,
    networkId,
    networkIds,
    nativeToken,
    payers,
    payer,
    isPayer,
    deposit,
    payload,
    txMetadata,
    isLoadingPayload,
    feeEstimate,
    isLoadingFeeEstimate,
    errorFeeEstimate,
    hasEnoughFunds,
    canRegister,
    isAlreadyRegistered,
    isRegistrationClosed,
    isRegistrationStatusUnknown,
    changeNetwork,
    setPayer,
    onSubmitted,
  } = useBittensorRegisterWizard()
  const network = useNetworkById(networkId)
  const networkPicker = useOpenClose()
  const payerPicker = useOpenClose()

  const handleSelectPayer = useCallback(
    (address: string) => {
      setPayer(address)
      payerPicker.close()
    },
    [payerPicker, setPayer]
  )

  return (
    <BittensorModalLayout
      header={
        <BittensorStakingModalHeader
          title={t("Register on Bittensor")}
          withClose
          onCloseModal={close}
        />
      }
      contentClassName="text-body-secondary flex size-full flex-col gap-8 p-12 pt-0 text-sm leading-paragraph"
    >
      <p>
        {t(
          "Before {{name}} can receive funds, it must be registered on the network. Another of your accounts pays a one-time deposit, which stays locked in the paying account for good.",
          { name: account?.name ?? t("this account") }
        )}
      </p>

      <div className="flex flex-col gap-4 rounded bg-grey-900 p-4">
        <Row label={t("Account")}>
          <StakingAccountDisplay address={account?.address} chainId={networkId} className="px-4" />
        </Row>
        <Row label={t("Network")}>
          <PillButton
            className="h-16 max-w-full rounded px-4"
            onClick={networkPicker.open}
            disabled={networkIds.length < 2}
          >
            <div className="flex h-16 max-w-full items-center gap-4 text-base text-body">
              <NetworkLogo networkId={networkId} className="size-12 shrink-0" />
              <div className="grow truncate leading-base">{network?.name ?? "Bittensor"}</div>
            </div>
          </PillButton>
        </Row>
        <Row label={t("Paid by")}>
          {payers.length ? (
            <BondAccountPillButton address={payer?.address} onClick={payerPicker.open} />
          ) : (
            <span className="text-alert-warn">{t("Fund another Bittensor account first")}</span>
          )}
        </Row>
      </div>

      <div className="grow" />

      <div className="flex flex-col gap-2 rounded bg-grey-900 p-6">
        <Row label={t("Deposit, locked for good")}>
          {typeof deposit === "bigint" && nativeToken ? (
            <TokensAndFiat planck={deposit} tokenId={nativeToken.id} noFiat />
          ) : (
            <div className="h-8 w-24 animate-pulse rounded-xs bg-grey-800" />
          )}
        </Row>
        <Row label={t("Estimated fee")}>
          <StakingFeeEstimate
            plancks={feeEstimate}
            tokenId={nativeToken?.id}
            isLoading={isLoadingFeeEstimate}
            error={errorFeeEstimate}
          />
        </Row>
      </div>

      {isAlreadyRegistered && (
        <p className="text-alert-warn">
          {t("This account is already registered on {{network}}.", {
            network: network?.name ?? "Bittensor",
          })}
        </p>
      )}

      {isRegistrationClosed && (
        <p className="text-alert-warn">
          {t("{{network}} isn't accepting registrations right now.", {
            network: network?.name ?? "Bittensor",
          })}
        </p>
      )}

      {isRegistrationStatusUnknown && (
        <p className="text-alert-warn">
          {t("Couldn't check whether {{network}} is accepting registrations.", {
            network: network?.name ?? "Bittensor",
          })}
        </p>
      )}

      {hasEnoughFunds === false && (
        <p className="text-alert-warn">
          {t("The paying account doesn't have enough {{symbol}} for the deposit and the fee.", {
            symbol: nativeToken?.symbol ?? "TAO",
          })}
        </p>
      )}

      <div className="grid w-full grid-cols-2 gap-8">
        <Button onClick={close}>{t("Cancel")}</Button>
        {isLoadingPayload || !payload ? (
          <Button primary disabled>
            {t("Register")}
          </Button>
        ) : (
          <SapiSendButton
            containerId={CONTAINER_ID}
            label={t("Register")}
            payload={payload}
            txMetadata={txMetadata}
            onSubmitted={onSubmitted}
            onError={flows.bittensor_registration.failed}
            disabled={!canRegister}
          />
        )}
      </div>

      <BittensorNetworkPicker
        containerId={CONTAINER_ID}
        isOpen={networkPicker.isOpen}
        networkIds={networkIds}
        value={networkId}
        onSelect={changeNetwork}
        onDismiss={networkPicker.close}
      />

      <BondAccountPicker
        containerId={CONTAINER_ID}
        isOpen={payerPicker.isOpen}
        account={payer}
        token={nativeToken}
        filter={isPayer}
        onBackClick={payerPicker.close}
        onCloseClick={close}
        onAddressSelected={handleSelectPayer}
      />
    </BittensorModalLayout>
  )
}

const RegisterFollowUp = () => {
  const { close } = useBittensorRegisterModal()
  const { hash, networkId } = useBittensorRegisterWizard()

  if (!hash || !networkId) return null

  return (
    <div className="size-full p-12">
      <TxProgress hash={hash} networkIdOrHash={networkId} onClose={close} />
    </div>
  )
}

const RegisterRouter = () => {
  const { step } = useBittensorRegisterWizard()
  return step === "form" ? <RegisterForm /> : <RegisterFollowUp />
}

export const BittensorRegisterModal = () => {
  const { isOpen, args, openKey, close } = useBittensorRegisterModal()

  return (
    <Modal
      analyticsId="bittensor_registration"
      containerId="main"
      isOpen={isOpen}
      onDismiss={close}
    >
      <div
        id={CONTAINER_ID}
        className={cn(
          "relative flex h-150 max-h-dvh w-100 max-w-dvw flex-col overflow-hidden bg-black",
          !IS_POPUP && "rounded border border-grey-850"
        )}
      >
        {args && (
          <BittensorRegisterWizardProvider key={openKey}>
            <Suspense fallback={<SuspenseTracker name="BittensorRegisterModal" />}>
              <RegisterRouter />
            </Suspense>
          </BittensorRegisterWizardProvider>
        )}
      </div>
    </Modal>
  )
}
