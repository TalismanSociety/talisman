import { InfoIcon } from "@talismn/icons"
import { WithTooltip } from "@ui/components/WithTooltip"
import { shortenAddress } from "@ui/util/shortenAddress"
import { useTranslation } from "react-i18next"

import { TokensAndFiat } from "../Asset/TokensAndFiat"
import { useSendFunds } from "./useSendFunds"

export const RegistrationDepositLabel = () => {
  const { t } = useTranslation()
  return (
    <>
      {t("Registration deposit")}
      <WithTooltip
        className="ml-1"
        tooltip={t(
          "Rotating quantum-resistant and hashed accounts must be registered before they receive funds. The deposit is set by the network."
        )}
      >
        <InfoIcon className="inline align-text-top" />
      </WithTooltip>
    </>
  )
}

export const RegistrationDepositAmount = () => {
  const { registrationDeposit, token } = useSendFunds()
  if (registrationDeposit === null || !token) return null
  return <TokensAndFiat planck={registrationDeposit} tokenId={token.id} />
}

export const RegistrationDepositRow = () => {
  const { registrationDeposit } = useSendFunds()
  if (registrationDeposit === null) return null

  return (
    <div className="flex w-full items-center justify-between gap-4">
      <div className="whitespace-nowrap">
        <RegistrationDepositLabel />
      </div>
      <RegistrationDepositAmount />
    </div>
  )
}

export const RegistrationNotice = () => {
  const { t } = useTranslation()
  const { registrationDeposit, token, network } = useSendFunds()

  if (registrationDeposit === null || !token) return null

  return (
    <p className="text-center text-body-secondary text-xs">
      {t(
        "This address isn't registered on {{network}} yet. Sending registers it: you pay a one-time deposit, which stays locked in your account for good.",
        { network: network?.name ?? "Bittensor" }
      )}
    </p>
  )
}

export const ReceivingAddressDisplay = ({ address }: { address: string }) => (
  <WithTooltip tooltip={<span className="break-all font-mono">{address}</span>}>
    <span className="font-mono text-body">{shortenAddress(address, 8, 8)}</span>
  </WithTooltip>
)
