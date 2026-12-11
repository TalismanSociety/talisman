import type { Account } from "@core/domains/keyring/exports"
import { getAccountSignetUrl, isAccountBittensorPq } from "@core/domains/keyring/exports"
import { BITTENSOR_PQ_CURVE_INFO } from "@talismn/crypto"
import {
  AtomIcon,
  EyeIcon,
  LinkIcon,
  PolkadotVaultIcon,
  SignetIcon,
  UsbIcon,
  UsersIcon,
} from "@talismn/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { cn } from "@ui/util/cn"
import { type FC, useMemo } from "react"
import { useTranslation } from "react-i18next"

type AccountTypeIconProps = {
  account?: Account | null
  showLinked?: boolean
  className?: string
}

export const AccountTypeIcon: FC<AccountTypeIconProps> = ({ account, showLinked, className }) => {
  const { t } = useTranslation()

  const [Icon, tooltip] = useMemo(() => {
    if (!account) return [undefined, undefined]
    const { type } = account

    if (isAccountBittensorPq(account)) {
      const { scheme, mode } = BITTENSOR_PQ_CURVE_INFO[account.curve]
      return [
        AtomIcon,
        mode === "rotating"
          ? t("Quantum-resistant account, {{scheme}}, rotating keys (Bittensor only)", {
              scheme,
            })
          : t("Quantum-resistant account, {{scheme}} (Bittensor only)", { scheme }),
      ]
    }
    if (showLinked && type === "keypair") return [LinkIcon, t("Local account")]
    if (["ledger-ethereum", "ledger-polkadot", "ledger-solana"].includes(type))
      return [UsbIcon, t("Ledger account")]
    if (type === "polkadot-vault") return [PolkadotVaultIcon, t("Polkadot Vault account")]
    if (type === "watch-only") return [EyeIcon, t("Watched account")]
    if (type === "contact") return [UsersIcon, t("Contact")]
    if (type === "signet") {
      const signetUrl = getAccountSignetUrl(account)
      return [
        SignetIcon,
        signetUrl !== undefined
          ? t("Signet Vault: {{url}}", { url: signetUrl })
          : t("Signet Vault"),
      ]
    }

    return [undefined, undefined]
  }, [account, showLinked, t])

  if (!origin || !Icon) return null

  // wrap icon with a span as tooltip trigger needs a ref to it's children
  return (
    <Tooltip>
      <TooltipTrigger asChild className="flex flex-col justify-center">
        <span>
          <Icon className={cn(className)} />
        </span>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}
