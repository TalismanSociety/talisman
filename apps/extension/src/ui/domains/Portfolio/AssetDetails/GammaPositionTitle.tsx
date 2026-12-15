import type { Address } from "@core/types/base"
import type { GammaDepositOwnership } from "@talismn/balances"
import { InfoIcon } from "@talismn/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { FormattedAddress } from "@ui/domains/Account/FormattedAddress"
import { CopyAddressIconButton } from "@ui/domains/CopyAddress/CopyAddressIconButton"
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
  return (
    <div className="flex max-w-[calc(100vw-3rem)] flex-col gap-3">
      <div className="max-w-md leading-normal">
        {kind === "own" && <DepositDescription address={address} spendLimit={spendLimit} />}
        {kind === "unknown" && (
          <>
            <Identity address={address} />
            <div>
              {t("You own these credits, but we couldn’t confirm who controls this address.")}
            </div>
          </>
        )}
        {kind === "lent" && (
          <Trans t={t}>
            Lent to <Identity address={address} />
          </Trans>
        )}
        {kind === "borrowed" && (
          <Trans t={t}>
            Borrowed from <Identity address={address} />
          </Trans>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="min-w-0 break-all">{address}</span>
        <CopyAddressIconButton address={address} className="shrink-0 text-[1.2em]" />
      </div>
    </div>
  )
}

const DepositDescription = ({
  address,
  spendLimit,
}: {
  address: Address
  spendLimit?: BigNumber
}) => {
  const { t } = useTranslation()
  if (!spendLimit)
    return (
      <Trans t={t}>
        <Identity address={address} /> can spend these credits on subnet services without a daily
        limit.
      </Trans>
    )
  if (spendLimit.isZero())
    return (
      <Trans t={t}>
        <Identity address={address} /> can’t spend these credits because the daily limit is zero.
      </Trans>
    )
  return (
    <Trans t={t}>
      <Identity address={address} /> can spend these credits on subnet services up to the daily
      limit.
    </Trans>
  )
}

const Identity = ({ address }: { address: Address }) => (
  <FormattedAddress
    address={address}
    localOnly
    noTooltip
    className="align-middle font-bold text-body"
  />
)
