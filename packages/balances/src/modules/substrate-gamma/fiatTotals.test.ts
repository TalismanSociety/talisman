import {
  type SubGammaToken,
  type SubNativeToken,
  subGammaTokenId,
  subNativeTokenId,
} from "@talismn/chaindata-provider"
import { fetchTokenRates } from "@talismn/token-rates"
import { afterEach, describe, expect, it, vi } from "vitest"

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
  coingeckoId: "bittensor",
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
  afterEach(() => vi.unstubAllGlobals())

  it("count at the fetched rates in the total and the unavailable sums, not the transferable one", async () => {
    // coingecko rows per requested id and currency: [price, market cap, 24h change]
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ json: () => Promise.resolve([[[300, null, null]]]) })
    )
    const tokens = { [tao.id]: tao, [gamma.id]: gamma }
    const tokenRates = await fetchTokenRates(tokens, ["usd"], { apiUrl: "https://rates.test" })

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
      tokens,
      tokenRates,
    })

    const { total, unavailable, transferable } = balances.sum.fiat("usd")
    expect({ total, unavailable, transferable }).toEqual({
      total: 3002.5,
      unavailable: 2.5,
      transferable: 3000,
    })
  })
})
