import { type Account, isAccountBittensorPqRotating } from "@core/domains/keyring/exports"
import { encodeBittensorPqReceivingAddress, hex } from "@talismn/crypto"

export const getBittensorReceivingAddress = (account: Account | null | undefined) =>
  isAccountBittensorPqRotating(account)
    ? encodeBittensorPqReceivingAddress(hex.decode(account.pqDescriptor.slice(2)))
    : null
