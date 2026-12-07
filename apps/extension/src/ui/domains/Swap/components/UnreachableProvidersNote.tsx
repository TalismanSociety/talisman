import { AlertCircleIcon } from "@talismn/icons"
import { useTranslation } from "react-i18next"

/**
 * The line by the quotes while a provider gave no answer (a rate limit, an outage): the quotes
 * shown may not hold the best rate, so none of them carries the Best Rate pill.
 */
export const UnreachableProvidersNote = () => {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-[6px] text-body-secondary text-xs">
      <AlertCircleIcon className="h-[14px] w-[14px] shrink-0 text-[#f48f45]" />
      <span>{t("Some providers couldn't be reached, so a better rate may be missing.")}</span>
    </div>
  )
}
