import type { Account } from "@core/domains/keyring/exports"
import { AtomIcon } from "@talismn/icons"
import { Button } from "@ui/components/Button"
import { cn } from "@ui/util/cn"
import type { FC } from "react"
import { useTranslation } from "react-i18next"

import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import { shouldOfferRegistration, useActiveNetworkRegistrations } from "./useBittensorRegistration"

export const BittensorRegisterBanner: FC<{
  account: Account | null | undefined
  entry: "portfolio" | "receive"
  className?: string
}> = ({ account, entry, className }) => {
  const { t } = useTranslation()
  const { open } = useBittensorRegisterModal()
  const registrations = useActiveNetworkRegistrations(account)

  if (!account || !shouldOfferRegistration(registrations.map((r) => r.registration))) return null

  return (
    <div
      className={cn(
        "flex items-center gap-6 rounded bg-grey-900 p-6 text-body-secondary text-sm leading-paragraph",
        className
      )}
    >
      <AtomIcon className="shrink-0 text-lg text-primary" />
      <div className="flex grow flex-col gap-1">
        <div className="text-body">
          {t("Register this account on Bittensor before it can receive funds.")}
        </div>
        <div className="text-xs">
          {t(
            "Another of your accounts pays a one-time deposit. No TAO yet? Receive TAO on another Bittensor account and pay from it."
          )}
        </div>
      </div>
      <Button
        small
        primary
        className="shrink-0"
        onClick={() => open({ address: account.address, entry })}
      >
        {t("Register")}
      </Button>
    </div>
  )
}
