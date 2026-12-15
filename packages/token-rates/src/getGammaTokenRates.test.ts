import {
  subGammaTokenId,
  subNativeTokenId,
  type Token,
  type TokenList,
} from "@talismn/chaindata-provider"

import { getGammaTokenRates } from "./getGammaTokenRates"
import type { TokenRates, TokenRatesList } from "./types"

const TAO_ID = subNativeTokenId("bittensor")
const GAMMA_ID = subGammaTokenId("bittensor", 25)
const GAMMA_2_ID = subGammaTokenId("bittensor", 51)

const token = (id: string, type: string, networkId = "bittensor") =>
  ({ id, type, networkId }) as Token
const tokens: TokenList = {
  [TAO_ID]: token(TAO_ID, "substrate-native"),
  [GAMMA_ID]: token(GAMMA_ID, "substrate-gamma"),
  [GAMMA_2_ID]: token(GAMMA_2_ID, "substrate-gamma"),
  dot: token("dot", "substrate-native", "polkadot"),
}
const rates = (prices: Partial<Record<keyof TokenRates, number | null>>) =>
  Object.fromEntries(
    Object.entries(prices).map(([currency, price]) => [
      currency,
      price === null ? null : { price, marketCap: 1e10, change24h: 2 },
    ])
  ) as TokenRates

describe("getGammaTokenRates", () => {
  it("prices each gamma credit at 1 USD, converted with the native token's cross rate", () => {
    const tokenRates: TokenRatesList = {
      [TAO_ID]: rates({ usd: 300, aud: 450, tao: 1 }),
      dot: rates({ usd: 8, aud: 12, tao: 8 / 300 }),
    }

    expect(getGammaTokenRates(tokens, tokenRates)).toEqual({
      [GAMMA_ID]: { usd: { price: 1 }, aud: { price: 1.5 }, tao: { price: 1 / 300 } },
      [GAMMA_2_ID]: { usd: { price: 1 }, aud: { price: 1.5 }, tao: { price: 1 / 300 } },
    })
  })

  it("is null in a currency the native token has no rate in", () => {
    const tokenRates: TokenRatesList = { [TAO_ID]: rates({ usd: 300, aud: null, btc: 0.003 }) }

    expect(getGammaTokenRates({ [GAMMA_ID]: tokens[GAMMA_ID] }, tokenRates)).toEqual({
      [GAMMA_ID]: { usd: { price: 1 }, aud: null, btc: { price: 0.00001 } },
    })
  })

  it.each([
    ["has no USD price", { [TAO_ID]: rates({ usd: null, aud: 450 }) }],
    ["has a USD price of 0", { [TAO_ID]: rates({ usd: 0, aud: 450 }) }],
    ["has no rates (testnet: no coingecko id)", { [TAO_ID]: null as unknown as TokenRates }],
    ["is missing from the rates", { dot: rates({ usd: 8 }) }],
  ])("is null when the native token %s", (_, tokenRates: TokenRatesList) => {
    expect(getGammaTokenRates({ [GAMMA_ID]: tokens[GAMMA_ID] }, tokenRates)).toEqual({
      [GAMMA_ID]: null,
    })
  })

  it("ignores a market rate fetched for the gamma credit itself", () => {
    const tokenRates: TokenRatesList = {
      [TAO_ID]: rates({ usd: 300 }),
      [GAMMA_ID]: rates({ usd: 5 }),
    }

    expect(getGammaTokenRates({ [GAMMA_ID]: tokens[GAMMA_ID] }, tokenRates)).toEqual({
      [GAMMA_ID]: { usd: { price: 1 } },
    })
  })

  it("uses the native token of the gamma credit's own network", () => {
    const testnetGammaId = subGammaTokenId("bittensor-testnet", 25)
    const tokenRates: TokenRatesList = {
      [TAO_ID]: rates({ usd: 300 }),
      [subNativeTokenId("bittensor-testnet")]: rates({ usd: 400, aud: 600 }),
    }

    expect(
      getGammaTokenRates(
        { [testnetGammaId]: token(testnetGammaId, "substrate-gamma", "bittensor-testnet") },
        tokenRates
      )
    ).toEqual({ [testnetGammaId]: { usd: { price: 1 }, aud: { price: 1.5 } } })
  })
})
