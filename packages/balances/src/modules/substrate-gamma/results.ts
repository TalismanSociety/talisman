import { isAddressEqual } from "@talismn/crypto"

import type { FetchBalanceResults } from "../../types/IBalanceModule"
import type { BalanceDef } from "../shared/types"
import { refills, toGammaDeposit } from "./chain"
import type { MODULE_TYPE } from "./config"
import { toGammaBalance } from "./deposits"
import { type GammaStorage, gammaSlotId } from "./storage"

/** Any deposit in `storage` whose spendable amount grows with the block number */
export const anyRefills = ({ deposits }: GammaStorage, now: bigint) =>
  [...deposits.values()].some((deposit) => !!deposit && refills(deposit, now))

export const toGammaResults = (
  balanceDefs: BalanceDef<typeof MODULE_TYPE>[],
  { fundedKeys, deposits, owners, held }: GammaStorage,
  now: bigint
): FetchBalanceResults => ({
  success: balanceDefs.flatMap(({ token, address }) => {
    const { netuid } = token
    const slot = gammaSlotId(netuid, address)
    const funded = (fundedKeys.get(slot) ?? []).flatMap((hotkey) => {
      const stored = deposits.get(gammaSlotId(netuid, hotkey))
      return stored ? [toGammaDeposit(netuid, hotkey, stored, now)] : []
    })
    const own = deposits.get(slot)
    const borrowed =
      own && !isAddressEqual(own.coldkey, address)
        ? toGammaDeposit(netuid, address, own, now)
        : null
    const balance = toGammaBalance(address, token.id, funded, owners, borrowed, held.get(slot))
    return balance ? [balance] : []
  }),
  errors: [],
})
