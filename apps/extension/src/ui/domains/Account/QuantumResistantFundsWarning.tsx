import { AlertTriangleIcon } from "@talismn/icons"
import { cn } from "@ui/util/cn"
import type { FC } from "react"
import { useTranslation } from "react-i18next"

export const QuantumResistantFundsWarning: FC<{ className?: string }> = ({ className }) => {
  const { t } = useTranslation()

  return (
    <div
      className={cn(
        "flex gap-4 rounded-sm bg-alert-warn/10 p-6 text-left text-alert-warn text-xs leading-paragraph",
        className
      )}
    >
      <AlertTriangleIcon className="mt-0.5 shrink-0 text-sm" />
      <p>
        {t(
          "Quantum-resistant accounts only work on Bittensor and Bittensor Testnet. Funds sent to them on any other network will be lost forever."
        )}
      </p>
    </div>
  )
}
