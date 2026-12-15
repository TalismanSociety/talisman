import { getAccountGenesisHash } from "@core/domains/keyring/exports"
import type { Address } from "@core/types/base"
import type { GammaDepositOwnership } from "@talismn/balances"
import { InfoIcon } from "@talismn/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { CopyAddressIconButton } from "@ui/domains/CopyAddress/CopyAddressIconButton"
import { useAccountByAddress } from "@ui/state/accounts"
import type BigNumber from "bignumber.js"
import { Trans, useTranslation } from "react-i18next"

export type GammaPosition = {
  kind: GammaDepositOwnership | "borrowed"
  address: Address
}

type GammaPositionTitleProps = {
  position: GammaPosition
  title: string
  spendLimit?: BigNumber
}

export const GammaPositionTitle = ({ position, title, spendLimit }: GammaPositionTitleProps) => (
  <Tooltip interactive placement="bottom-start">
    <TooltipTrigger asChild tabIndex={0}>
      <span className="inline-flex items-center gap-2">
        {title}
        <InfoIcon className="shrink-0 font-normal text-[0.85em] text-body-secondary" />
      </span>
    </TooltipTrigger>
    <TooltipContent>
      <PositionDetails {...position} spendLimit={spendLimit} />
    </TooltipContent>
  </Tooltip>
)

const PositionDetails = ({
  kind,
  address,
  spendLimit,
}: GammaPosition & { spendLimit?: BigNumber }) => {
  const { t } = useTranslation()
  const account = useAccountByAddress(address)
  return (
    <div className="flex max-w-[calc(100vw-3rem)] flex-col gap-2">
      <div>
        {kind === "own" && (
          <div className="max-w-md wrap-anywhere">
            <div className="mb-2 font-bold text-body">
              {t("Your key")}
              {account?.name && ` · ${account.name}`}
            </div>
            {t("You own these credits. They pay for services on this subnet.")}{" "}
            {!spendLimit
              ? t("This key can spend them without a daily limit.")
              : spendLimit.isZero()
                ? t("Spending is paused because this key’s daily limit is zero.")
                : t("This key can spend up to its daily limit.")}
          </div>
        )}
        {kind === "unknown" && (
          <div className="max-w-md">
            <div className="mb-2 font-bold text-body">{t("Unknown key owner")}</div>
            {t("You own these credits, but we couldn’t confirm who controls this key.")}
          </div>
        )}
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
