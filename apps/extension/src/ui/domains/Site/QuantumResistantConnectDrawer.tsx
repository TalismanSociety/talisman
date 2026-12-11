import type { Account } from "@core/domains/keyring/exports"
import { AlertTriangleIcon } from "@talismn/icons"
import { Button } from "@ui/components/Button"
import { Drawer } from "@ui/components/Drawer"
import { DrawerContent } from "@ui/components/DrawerContent"
import { useMarkOverlayCompleted } from "@ui/hooks/analytics/useOverlayAnalytics"
import type { FC } from "react"
import { useTranslation } from "react-i18next"

import { AccountIcon } from "../Account/AccountIcon"
import { QuantumResistantFundsWarning } from "../Account/QuantumResistantFundsWarning"

const ConfirmButton: FC<{ onConfirm: () => void }> = ({ onConfirm }) => {
  const { t } = useTranslation()
  const markOverlayCompleted = useMarkOverlayCompleted()

  return (
    <Button
      color="orange"
      onClick={() => {
        markOverlayCompleted()
        onConfirm()
      }}
    >
      {t("I understand")}
    </Button>
  )
}

export const QuantumResistantConnectDrawer: FC<{
  accounts: Account[]
  onCancel: () => void
  onConfirm: () => void
}> = ({ accounts, onCancel, onConfirm }) => {
  const { t } = useTranslation()

  return (
    <Drawer
      analyticsId="quantum_resistant_connect_warning"
      anchor="bottom"
      isOpen={accounts.length > 0}
      onDismiss={onCancel}
      containerId="main"
    >
      <DrawerContent className="flex flex-col items-center text-center">
        <div className="flex size-24 items-center justify-center rounded-full bg-alert-warn/10">
          <AlertTriangleIcon className="inline-block size-12 text-alert-warn" />
        </div>
        <div className="mt-6 font-bold text-md">{t("Only works on Bittensor")}</div>
        <div className="mt-6 flex max-h-48 flex-wrap justify-center gap-4 overflow-y-auto">
          {accounts.map((account) => (
            <div
              key={account.address}
              className="flex items-center gap-3 rounded-full bg-grey-850 py-2 pr-6 pl-2 text-sm"
            >
              <AccountIcon className="text-md" address={account.address} />
              <span className="truncate">{account.name}</span>
            </div>
          ))}
        </div>
        <div className="mt-6 text-body-secondary text-sm leading-paragraph">
          {t("Talisman can't tell which network this app is on.")}
        </div>
        <QuantumResistantFundsWarning className="mt-6 w-full" />
        <div className="mt-10 grid w-full grid-cols-2 gap-8">
          <Button onClick={onCancel}>{t("Cancel")}</Button>
          <ConfirmButton onConfirm={onConfirm} />
        </div>
      </DrawerContent>
    </Drawer>
  )
}
