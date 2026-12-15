import type { Balances } from "@talismn/balances"
import type { NetworkId } from "@talismn/chaindata-provider"
import { isNotNil } from "@talismn/util"
import { useMemo } from "react"
import { holdsGammaBorrowed } from "../holdsGammaBorrowed"

export const usePortfolioNetworkIds = (balances: Balances) => {
  return useMemo<NetworkId[]>(
    () =>
      [
        ...new Set(
          balances.each
            .filter((b) => b.total.planck > 0 || holdsGammaBorrowed(b))
            .map((b) => b.networkId)
        ),
      ].filter(isNotNil),
    [balances]
  )
}
