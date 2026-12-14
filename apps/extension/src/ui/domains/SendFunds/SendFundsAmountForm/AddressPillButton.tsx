import { getAccountGenesisHash } from "@core/domains/keyring/exports"
import { PillButton } from "@ui/components/PillButton"
import { WithTooltip } from "@ui/components/WithTooltip"
import { useFormattedAddress } from "@ui/hooks/useFormattedAddress"
import { useAccountByAddress } from "@ui/state/accounts"
import { cn } from "@ui/util/cn"
import { type FC, useMemo } from "react"

import { AccountIcon } from "../../Account/AccountIcon"
import { AccountTypeIcon } from "../../Account/AccountTypeIcon"
import { Address } from "../../Account/Address"

type AddressPillButtonProps = {
  address?: string | null
  genesisHash?: `0x${string}` | null
  bittensorOnly?: boolean
  className?: string
  onClick?: () => void
}

export const AddressPillButton: FC<AddressPillButtonProps> = ({
  address,
  genesisHash: tokenGenesisHash,
  bittensorOnly,
  className,
  onClick,
}) => {
  const account = useAccountByAddress(address as string)

  const { name, genesisHash: accountGenesisHash } = useMemo(() => {
    if (account) return { name: account.name, genesisHash: getAccountGenesisHash(account) }
    return { name: undefined, genesisHash: undefined }
  }, [account])

  const formattedAddress = useFormattedAddress(
    address ?? undefined,
    tokenGenesisHash ?? accountGenesisHash
  )
  const displayAddress = useMemo(
    () => (account ? formattedAddress : address) ?? undefined,
    [account, address, formattedAddress]
  )

  if (!address) return null

  return (
    <PillButton className={cn("h-16 max-w-full px-4!", className)} onClick={onClick}>
      <div className="flex h-16 max-w-full flex-nowrap items-center gap-4 overflow-x-hidden text-base text-body">
        <AccountIcon
          className="text-lg!"
          address={address}
          genesisHash={accountGenesisHash}
          bittensorOnly={bittensorOnly}
        />
        <div className="grow truncate leading-base">
          {name ? (
            <WithTooltip tooltip={displayAddress}>{name}</WithTooltip>
          ) : (
            <Address address={displayAddress} startCharCount={6} endCharCount={6} />
          )}
        </div>
        <AccountTypeIcon account={account} className="text-primary-500" />
      </div>
    </PillButton>
  )
}
