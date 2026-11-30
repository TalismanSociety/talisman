import {
  type SubGammaToken,
  type SubNativeToken,
  subGammaTokenId,
  subNativeTokenId,
} from "@talismn/chaindata-provider"
import type { TokenRates } from "@talismn/token-rates"
import { describe, expect, it } from "vitest"

import { Balance } from "../../classes/Balance"
import { Balances } from "../../classes/Balances"
import type { BalanceJson } from "../../types"
import { toGammaBalance } from "./deposits"

const COLDKEY = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const HOTKEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"

const tao = {
  id: subNativeTokenId("bittensor"),
  type: "substrate-native",
  platform: "polkadot",
  networkId: "bittensor",
  symbol: "TAO",
  decimals: 9,
  isDefault: true,
} as SubNativeToken

const gamma = {
  id: subGammaTokenId("bittensor", 25),
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 25,
  symbol: "γSN25",
  decimals: 9,
  isDefault: true,
  isTransferable: false,
} as SubGammaToken

describe("gamma credits in fiat totals", () => {
  it("count in the total and the unavailable sums, not the transferable one", () => {
    const gammaJson = toGammaBalance(
      COLDKEY,
      gamma.id,
      [{ netuid: 25, hotkey: HOTKEY, balance: 2_500_000_000n, spendable: 0n, dailySpendCap: 0n }],
      new Map()
    )
    if (!gammaJson) throw new Error("expected a balance")
    const taoJson = {
      source: "substrate-native",
      status: "live",
      address: COLDKEY,
      networkId: "bittensor",
      tokenId: tao.id,
      value: "10000000000",
    } as BalanceJson

    const balances = new Balances([new Balance(taoJson), new Balance(gammaJson)], {
      tokens: { [tao.id]: tao, [gamma.id]: gamma },
      tokenRates: {
        [tao.id]: { usd: { price: 300 } } as TokenRates,
        [gamma.id]: { usd: { price: 1 } } as TokenRates,
      },
    })

    const { total, unavailable, transferable } = balances.sum.fiat("usd")
    expect({ total, unavailable, transferable }).toEqual({
      total: 3002.5,
      unavailable: 2.5,
      transferable: 3000,
    })
  })
})
