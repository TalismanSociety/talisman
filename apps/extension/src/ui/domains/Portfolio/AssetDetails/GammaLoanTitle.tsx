import { getAccountGenesisHash } from "@core/domains/keyring/exports"
import type { Address } from "@core/types/base"
import { InfoIcon } from "@talismn/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { CopyAddressIconButton } from "@ui/domains/CopyAddress/CopyAddressIconButton"
import { useAccountByAddress } from "@ui/state/accounts"
import { Trans, useTranslation } from "react-i18next"

export type GammaLoan = {
  direction: "lent" | "borrowed"
  /** the other side of the loan: the key gamma was lent to, or the lender it came from */
  counterparty: Address
}

/** "Lent" or "Borrowed", naming the other side of the loan in a tooltip */
export const GammaLoanTitle = ({ loan }: { loan: GammaLoan }) => {
  const { t } = useTranslation()

  return (
    <Tooltip interactive placement="bottom-start">
      <TooltipTrigger asChild tabIndex={0}>
        <span className="inline-flex items-center gap-2">
          {loan.direction === "lent" ? t("Lent") : t("Borrowed")}
          <InfoIcon className="shrink-0 font-normal text-[0.85em] text-body-secondary" />
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <Counterparty loan={loan} />
      </TooltipContent>
    </Tooltip>
  )
}

const Counterparty = ({ loan: { direction, counterparty } }: { loan: GammaLoan }) => {
  const { t } = useTranslation()
  const account = useAccountByAddress(counterparty)

  return (
    // narrower than the window, so in the popup the address wraps instead of running off the edge
    <div className="flex max-w-[calc(100vw-3rem)] flex-col gap-2">
      <div>
        {direction === "lent" ? (
          <Trans t={t}>
            Lent to <Name name={account?.name} />
          </Trans>
        ) : (
          <Trans t={t}>
            Borrowed from <Name name={account?.name} />
          </Trans>
        )}
      </div>
      <div className="flex items-center gap-2">
        <AccountIcon
          address={counterparty}
          genesisHash={getAccountGenesisHash(account)}
          className="shrink-0 text-[1.2em]"
        />
        <span className="min-w-0 break-all">{counterparty}</span>
        <CopyAddressIconButton address={counterparty} className="shrink-0 text-[1.2em]" />
      </div>
    </div>
  )
}

const Name = ({ name }: { name?: string }) =>
  name ? <span className="text-body">{name}</span> : null
