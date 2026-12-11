import type { Account } from "@core/domains/keyring/exports"
import { CopyIcon } from "@talismn/icons"
import { Button } from "@ui/components/Button"
import { FadeIn } from "@ui/components/FadeIn"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { getBittensorReceivingAddress } from "@ui/domains/Account/BittensorRegistration/getBittensorReceivingAddress"
import { useBittensorRegisterModal } from "@ui/domains/Account/BittensorRegistration/useBittensorRegisterModal"
import type { BittensorRegistration } from "@ui/domains/Account/BittensorRegistration/useBittensorRegistration"
import { useNetworkById } from "@ui/state/chaindata"
import { shortenAddress } from "@ui/util/shortenAddress"
import { type FC, useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"

import { TextQrCode } from "./TextQrCode"
import { useCopyAddressModal } from "./useCopyAddressModal"
import { useCopyAddressWizard } from "./useCopyAddressWizard"

const QR_IMAGE_OPTIONS = {
  imageSize: 0.3,
  margin: 5,
}

export const CopyAddressUnregistered: FC<{
  account: Account
  networkId: string
  registration: BittensorRegistration
}> = ({ account, networkId, registration }) => {
  const { t } = useTranslation()
  const network = useNetworkById(networkId)
  const { logo, isLogoLoaded, copyReceivingAddress } = useCopyAddressWizard()
  const { close } = useCopyAddressModal()
  const { open: openRegister } = useBittensorRegisterModal()
  const receivingAddress = useMemo(() => getBittensorReceivingAddress(account), [account])
  const networkName = network?.name ?? "Bittensor"

  const handleCopyClick = useCallback(() => {
    if (receivingAddress) copyReceivingAddress(receivingAddress, networkId)
  }, [copyReceivingAddress, networkId, receivingAddress])

  const handleRegisterClick = useCallback(() => {
    close()
    openRegister({ address: account.address, networkId, entry: "receive" })
  }, [account.address, close, networkId, openRegister])

  if (!receivingAddress) return null

  if (registration === "unknown")
    return (
      <div className="flex w-full grow items-center justify-center text-body-secondary">
        {t("Checking registration…")}
      </div>
    )

  return (
    <>
      <div className="flex w-full grow flex-col items-center justify-center gap-6 py-6">
        <div className="h-52.5 w-52.5 rounded-lg bg-[#ffffff] p-8">
          {isLogoLoaded && (
            <FadeIn>
              <TextQrCode data={receivingAddress} image={logo} imageOptions={QR_IMAGE_OPTIONS} />
            </FadeIn>
          )}
        </div>
        <div className="flex flex-col items-center gap-1 text-center text-body-secondary leading-paragraph">
          <div>{t("Your {{network}} receiving address", { network: networkName })}</div>
          <Tooltip>
            <TooltipTrigger>
              <div className="text-body leading-none">{shortenAddress(receivingAddress, 8, 6)}</div>
            </TooltipTrigger>
            <TooltipContent>
              <div className="max-w-xs break-all">{receivingAddress}</div>
            </TooltipContent>
          </Tooltip>
        </div>
        <p className="text-center text-body-secondary text-xs leading-paragraph">
          {t(
            "Not registered on {{network}} yet. A wallet that supports quantum-resistant accounts registers it with the first payment and pays the one-time deposit.",
            { network: networkName }
          )}
        </p>
      </div>
      <Button fullWidth primary icon={CopyIcon} onClick={handleCopyClick}>
        {t("Copy Address")}
      </Button>
      <button
        type="button"
        className="mt-4 text-body-secondary text-xs underline hover:text-body"
        onClick={handleRegisterClick}
      >
        {t("Register it yourself")}
      </button>
    </>
  )
}
