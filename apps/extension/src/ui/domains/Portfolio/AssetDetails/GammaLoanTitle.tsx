import { getAccountGenesisHash } from "@core/domains/keyring/exports"
import type { Address } from "@core/types/base"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { useAccountByAddress } from "@ui/state/accounts"
import { shortenAddress } from "@ui/util/shortenAddress"
import { Trans, useTranslation } from "react-i18next"

export type GammaLoan = {
  direction: "lent" | "borrowed"
  /** the other side of the loan: the key gamma was lent to, or the lender it came from */
  counterparty: Address
}

/** "Lent to …" or "Borrowed from …", naming the other side by its icon and account or contact name */
export const GammaLoanTitle = ({ loan: { direction, counterparty } }: { loan: GammaLoan }) => {
  const { t } = useTranslation()

  // the row title capitalises each word; "to", "from" and the name keep their case
  return (
    <span className="inline-flex items-center gap-2 normal-case">
      {direction === "lent" ? (
        <Trans t={t}>
          Lent to <Counterparty address={counterparty} />
        </Trans>
      ) : (
        <Trans t={t}>
          Borrowed from <Counterparty address={counterparty} />
        </Trans>
      )}
    </span>
  )
}

const Counterparty = ({ address }: { address: Address }) => {
  const account = useAccountByAddress(address)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex min-w-0 items-center gap-2">
          <AccountIcon
            address={address}
            genesisHash={getAccountGenesisHash(account)}
            className="text-[1.2em]"
          />
          <span className="max-w-80 truncate">
            {account?.name ?? shortenAddress(address, 6, 6)}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{address}</TooltipContent>
    </Tooltip>
  )
}
