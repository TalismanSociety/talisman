import { getAccountGenesisHash } from "@core/domains/keyring/exports"
import type { Address } from "@core/types/base"
import type { GammaDepositOwnership } from "@talismn/balances"
import { InfoIcon } from "@talismn/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { CopyAddressIconButton } from "@ui/domains/CopyAddress/CopyAddressIconButton"
import { useAccountByAddress } from "@ui/state/accounts"
import { Trans, useTranslation } from "react-i18next"

export type GammaPosition = {
  kind: GammaDepositOwnership | "borrowed"
  address: Address
}

export const GammaPositionTitle = ({
  position,
  title,
}: {
  position: GammaPosition
  title: string
}) => (
  <Tooltip interactive placement="bottom-start">
    <TooltipTrigger asChild tabIndex={0}>
      <span className="inline-flex items-center gap-2">
        {title}
        <InfoIcon className="shrink-0 font-normal text-[0.85em] text-body-secondary" />
      </span>
    </TooltipTrigger>
    <TooltipContent>
      <PositionDetails {...position} />
    </TooltipContent>
  </Tooltip>
)

const PositionDetails = ({ kind, address }: GammaPosition) => {
  const { t } = useTranslation()
  const account = useAccountByAddress(address)
  return (
    <div className="flex max-w-[calc(100vw-3rem)] flex-col gap-2">
      <div>
        {kind === "own" && t("Your key")}
        {kind === "unknown" && t("Unknown key owner")}
        {kind === "lent" && (
          <Trans t={t}>
            Lent to <Name name={account?.name} />
          </Trans>
        )}
        {kind === "borrowed" && (
          <Trans t={t}>
            Borrowed from <Name name={account?.name} />
          </Trans>
        )}
      </div>
      <div className="flex items-center gap-2">
        <AccountIcon
          address={address}
          genesisHash={getAccountGenesisHash(account)}
          className="shrink-0 text-[1.2em]"
        />
        <span className="min-w-0 break-all">{address}</span>
        <CopyAddressIconButton address={address} className="shrink-0 text-[1.2em]" />
      </div>
    </div>
  )
}

const Name = ({ name }: { name?: string }) =>
  name ? <span className="text-body">{name}</span> : null
