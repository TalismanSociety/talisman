import type { Network, Token, TokenList } from "@talismn/chaindata-provider"
import { subGammaTokenId, subNativeTokenId } from "@talismn/chaindata-provider"
import { describe, expect, it } from "vitest"

import { getTokensForRates } from "./getTokensForRates"

const TAO_ID = subNativeTokenId("bittensor")
const GAMMA_ID = subGammaTokenId("bittensor", 25)

const tao = { id: TAO_ID, type: "substrate-native", networkId: "bittensor" } as Token
const gamma = { id: GAMMA_ID, type: "substrate-gamma", networkId: "bittensor" } as Token
const dot = {
  id: subNativeTokenId("polkadot"),
  type: "substrate-native",
  networkId: "polkadot",
} as Token
const allTokens: TokenList = { [TAO_ID]: tao, [GAMMA_ID]: gamma, [dot.id]: dot }

const networks = [
  { id: "bittensor", isDefault: true },
  { id: "polkadot", isDefault: true },
] as Network[]

describe("getTokensForRates", () => {
  it("keeps the native token of an active gamma token when the native token is off", () => {
    const result = getTokensForRates(
      allTokens,
      { [TAO_ID]: false, [GAMMA_ID]: true, [dot.id]: true },
      networks,
      {},
      []
    )

    expect(Object.keys(result).sort()).toEqual([GAMMA_ID, TAO_ID, dot.id].sort())
  })

  it("keeps the native token of an active alpha token when the native token is off", () => {
    const alpha = {
      id: "bittensor:substrate-dtao:25",
      type: "substrate-dtao",
      networkId: "bittensor",
    } as Token
    const result = getTokensForRates(
      { ...allTokens, [alpha.id]: alpha },
      { [TAO_ID]: false, [GAMMA_ID]: false, [alpha.id]: true, [dot.id]: false },
      networks,
      {},
      []
    )

    expect(Object.keys(result).sort()).toEqual([TAO_ID, alpha.id].sort())
  })

  it("returns only the active tokens when no gamma token is active", () => {
    const result = getTokensForRates(
      allTokens,
      { [TAO_ID]: false, [GAMMA_ID]: false, [dot.id]: true },
      networks,
      {},
      []
    )

    expect(Object.keys(result)).toEqual([dot.id])
  })

  it("adds no native token for a gamma token of an inactive network", () => {
    const result = getTokensForRates(
      allTokens,
      { [TAO_ID]: false, [GAMMA_ID]: true, [dot.id]: true },
      networks,
      { bittensor: false },
      []
    )

    expect(Object.keys(result)).toEqual([dot.id])
  })

  it("adds additionally registered tokens regardless of active state", () => {
    const result = getTokensForRates(allTokens, { [dot.id]: true }, networks, {}, [TAO_ID])

    expect(Object.keys(result).sort()).toEqual([TAO_ID, dot.id].sort())
  })
})
