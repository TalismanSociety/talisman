import { type Account, isAccountBittensorPqRotating } from "@core/domains/keyring/exports"
import { encodeBittensorPqReceivingAddress, hex } from "@talismn/crypto"
import { CopyIcon } from "@talismn/icons"
import { Button } from "@ui/components/Button"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { useNetworkById } from "@ui/state/chaindata"
import { copyAddress } from "@ui/util/copyAddress"
import { type FC, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import type { BittensorRegistration } from "./useBittensorRegistration"

const ReceivingAddress: FC<{ descriptor: `0x${string}` }> = ({ descriptor }) => {
  const { t } = useTranslation()
  const receivingAddress = useMemo(
    () => encodeBittensorPqReceivingAddress(hex.decode(descriptor.slice(2))),
    [descriptor]
  )

  return (
    <div className="flex w-full flex-col gap-4 rounded bg-grey-900 p-6 text-body-secondary text-xs leading-paragraph">
      <p>
        {t(
          "Share it only with the person who will register this account. Their wallet must support quantum-resistant accounts, and it pays the deposit when it sends the first funds."
        )}
      </p>
      <div className="break-all font-mono text-body">{receivingAddress}</div>
      <Button small icon={CopyIcon} onClick={() => copyAddress(receivingAddress)}>
        {t("Copy receiving address")}
      </Button>
    </div>
  )
}

export const BittensorUnregisteredReceive: FC<{
  account: Account
  networkId: string
  registration: BittensorRegistration
  onRegister: () => void
}> = ({ account, networkId, registration, onRegister }) => {
  const { t } = useTranslation()
  const network = useNetworkById(networkId)
  const { open } = useBittensorRegisterModal()
  const receivingAddress = useOpenClose()

  if (!isAccountBittensorPqRotating(account)) return null

  if (registration === "unknown")
    return (
      <div className="flex w-full grow items-center justify-center text-body-secondary">
        {t("Checking registration…")}
      </div>
    )

  return (
    <div className="flex w-full grow flex-col items-center justify-center gap-8 text-center text-body-secondary text-sm leading-paragraph">
      <p className="text-body">
        {t("Register this account on {{network}} before it can receive funds.", {
          network: network?.name ?? "Bittensor",
        })}
      </p>
      <p>
        {t(
          "Another of your accounts pays a one-time deposit. No TAO yet? Receive TAO on another Bittensor account and pay from it."
        )}
      </p>
      <Button
        fullWidth
        primary
        onClick={() => {
          onRegister()
          open({ address: account.address, networkId, entry: "receive" })
        }}
      >
        {t("Register")}
      </Button>
      {receivingAddress.isOpen ? (
        <ReceivingAddress descriptor={account.bittensorPqDescriptor} />
      ) : (
        <button
          type="button"
          className="text-body-secondary text-xs underline hover:text-body"
          onClick={receivingAddress.open}
        >
          {t("Ask someone else to register this account")}
        </button>
      )}
    </div>
  )
}
