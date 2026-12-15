import { isAddressEqual } from "@talismn/crypto"

import type { FetchBalanceResults } from "../../types/IBalanceModule"
import type { BalanceDef } from "../shared/types"
import { toGammaDeposit } from "./chain"
import type { MODULE_TYPE } from "./config"
import { toGammaBalance } from "./deposits"
import { type GammaStorage, gammaSlotId } from "./storage"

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
      return stored ? [toGammaDeposit(hotkey, stored, now)] : []
    })
    const own = deposits.get(slot)
    const borrowed =
      own && !isAddressEqual(own.coldkey, address) ? toGammaDeposit(address, own, now) : null
    const balance = toGammaBalance({
      address,
      tokenId: token.id,
      funded,
      owners,
      borrowed,
      held: held.get(slot),
    })
    return balance ? [balance] : []
  }),
  errors: [],
})
