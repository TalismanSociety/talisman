import { getAccountGenesisHash, getAccountSignetUrl } from "@core/domains/keyring/exports"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { AccountTypeIcon } from "@ui/domains/Account/AccountTypeIcon"
import { useAccountByAddress } from "@ui/state/accounts"
import { cn } from "@ui/util/cn"
import { shortenAddress } from "@ui/util/shortenAddress"
import { useTranslation } from "react-i18next"

export const PortfolioAccount = ({
  address,
  className,
}: {
  address: string
  className?: string
}) => {
  const { t } = useTranslation()
  const account = useAccountByAddress(address)
  // a gamma loan's other side can be a key that is neither an account nor a contact
  if (!account)
    return (
      <div className={cn("flex items-center gap-3", className)}>
        <AccountIcon className="text-[1em]!" address={address} />
        <div className="max-w-lg overflow-hidden text-ellipsis whitespace-nowrap">
          {shortenAddress(address, 6, 6)}
        </div>
      </div>
    )
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <AccountIcon
        className="text-[1em]!"
        address={address}
        genesisHash={getAccountGenesisHash(account)}
      />
      <div className="max-w-lg overflow-hidden text-ellipsis whitespace-nowrap">
        {account.name ?? t("Unknown")}
      </div>
      <AccountTypeIcon
        className="text-primary"
        type={account?.type}
        signetUrl={getAccountSignetUrl(account)}
      />
    </div>
  )
}
