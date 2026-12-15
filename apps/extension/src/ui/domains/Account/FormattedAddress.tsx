import { getAccountGenesisHash } from "@core/domains/keyring/exports"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { useFormattedAddress } from "@ui/hooks/useFormattedAddress"
import { useIsKnownAddress } from "@ui/hooks/useIsKnownAddress"
import { useAccountByAddress } from "@ui/state/accounts"
import { cn } from "@ui/util/cn"
import { shortenAddress } from "@ui/util/shortenAddress"
import type { FC } from "react"

import { AccountIcon } from "./AccountIcon"
import { AccountTypeIcon } from "./AccountTypeIcon"
import { Address } from "./Address"

const FormattedAddressTooltip: FC<{ address: string; genesisHash?: `0x${string}` | null }> = ({
  address,
  genesisHash,
}) => {
  const formattedAddress = useFormattedAddress(address, genesisHash)

  // caller may have formatted the address for a specific chain (ex substrate sign request), use formatted address only for network specific accounts
  const displayAddress = genesisHash ? formattedAddress : address

  return <TooltipContent>{displayAddress}</TooltipContent>
}

export const FormattedAddress: FC<{
  address: string
  localOnly?: boolean
  withSource?: boolean
  noTooltip?: boolean
  className?: string
}> = ({ address, localOnly, withSource, noTooltip, className }) => {
  const isKnown = useIsKnownAddress(address)
  const account = useAccountByAddress(address)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "inline-flex max-w-full items-baseline gap-[0.3em] overflow-hidden",
            className
          )}
        >
          <div>
            <AccountIcon
              address={address}
              genesisHash={getAccountGenesisHash(account)}
              className="inline-block align-middle text-[1.4em]"
            />
          </div>
          <span className="max-w-full truncate">
            {localOnly ? (
              account?.name || shortenAddress(address, 6, 6)
            ) : isKnown && isKnown.type === "account" ? (
              isKnown.value.name
            ) : (
              <Address address={address} noTooltip />
            )}
          </span>
          {withSource && account && <AccountTypeIcon className="text-primary" account={account} />}
        </span>
      </TooltipTrigger>
      {!noTooltip && (
        <FormattedAddressTooltip address={address} genesisHash={getAccountGenesisHash(account)} />
      )}
    </Tooltip>
  )
}
