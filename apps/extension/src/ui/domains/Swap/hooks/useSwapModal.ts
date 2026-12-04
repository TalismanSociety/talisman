import type { SwapEntry } from "@common/analytics/funds"
import type { TokenId } from "@talismn/chaindata-provider"

import { createGlobalOpenClose } from "@ui/hooks/createGlobalOpenClose"

export type SwapInit = {
  entry: SwapEntry
  fromTokenId?: TokenId
  toTokenId?: TokenId
  fromAddress?: string
  /** in planck of the from token: applies with `fromTokenId`, unless that is a native token */
  fromAmount?: string
}

export const [useSwapModal] = createGlobalOpenClose<SwapInit>()
