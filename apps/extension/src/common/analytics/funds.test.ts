import type { Network, Token } from "@talismn/chaindata-provider"
import { describe, expect, it } from "vitest"

import {
  addressFormatOf,
  networkIdForAnalytics,
  swapOfTransaction,
  tokenIdForAnalytics,
  tokenSymbolForAnalytics,
} from "./funds"

describe("swapOfTransaction", () => {
  const swap = { fromAmount: "1", toAmount: "1", to: "0x1" } as const

  it("names the provider and whether the swap crosses networks", () => {
    expect(
      swapOfTransaction({
        type: "swap-bittensor-evm",
        fromTokenId: "bittensor:substrate-native",
        toTokenId: "964:evm-native",
        ...swap,
      })
    ).toEqual({ protocol: "bittensor-evm", cross_chain: true })
    expect(
      swapOfTransaction({
        type: "swap-lifi",
        protocolName: "uniswap",
        fromTokenId: "1:evm-native",
        toTokenId: "1:evm-erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
        ...swap,
      })
    ).toEqual({ protocol: "lifi", cross_chain: false })
    expect(
      swapOfTransaction({
        type: "swap-bittensor-dtao",
        fromTokenId: "bittensor:substrate-native",
        toTokenId: "bittensor:substrate-dtao:64:5E2LP6EnZ54m3wS8s1yPvD5c3xo71kQroBw7aUVK32TKeZ5u",
        ...swap,
      })
    ).toEqual({ protocol: "bittensor-dtao", cross_chain: false })
  })

  it("is null for any other transaction", () => {
    expect(
      swapOfTransaction({ type: "transfer", tokenId: "1:evm-native", to: "0x1", value: "1" })
    ).toBeNull()
    expect(swapOfTransaction(undefined)).toBeNull()
  })
})

describe("networkIdForAnalytics", () => {
  const network = (id: string, platform: string, isCustom: boolean, isKnown: boolean) =>
    ({ id, platform, __isCustom: isCustom, __isKnown: isKnown }) as unknown as Network

  it("keeps Talisman's id, edited or not", () => {
    expect(networkIdForAnalytics(network("polkadot", "polkadot", false, true))).toBe("polkadot")
    expect(networkIdForAnalytics(network("polkadot", "polkadot", true, true))).toBe("polkadot")
  })

  it("hides a user-added chain id, a user-added genesis hash and a missing network", () => {
    expect(networkIdForAnalytics(network("987654321", "ethereum", true, false))).toBe("custom")
    expect(networkIdForAnalytics(network(`0x${"ab".repeat(32)}`, "polkadot", true, false))).toBe(
      "custom"
    )
    expect(networkIdForAnalytics(null)).toBe("custom")
  })
})

describe("addressFormatOf", () => {
  it("reads the encoding from the address, as mobile's <encoding>:<format>", () => {
    expect(addressFormatOf("0x1111111111111111111111111111111111111111")).toBe("ethereum:standard")
    expect(addressFormatOf("5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP", true)).toBe(
      "ss58:legacy"
    )
    expect(addressFormatOf("not an address")).toBe("unknown:standard")
  })

  it("reads a Bittensor receiving address as tao", () => {
    expect(
      addressFormatOf(
        "tao_AgZ-iNtppu5APX-yMm_rCQWW7JkkQL-qK4fsPbg-eAoY2Z472y7fC8p6nxGYBtAMa9grFbWPgCNRngOvbQbIYIE5O2HMT0nBML8"
      )
    ).toBe("tao:standard")
  })
})

describe("tokenSymbolForAnalytics", () => {
  const token = (symbol: string, isCustom: boolean, isKnown: boolean) =>
    ({ symbol, __isCustom: isCustom, __isKnown: isKnown }) as unknown as Token

  it("keeps the symbol of a Talisman token", () => {
    expect(tokenSymbolForAnalytics(token("USDC.e", false, true))).toBe("USDC.e")
  })

  it("reads a token whose symbol the user typed, added or edited, as unknown", () => {
    expect(tokenSymbolForAnalytics(token("ALICE", true, false))).toBe("unknown")
    expect(tokenSymbolForAnalytics(token("ALICE", true, true))).toBe("unknown")
  })

  it("reads a symbol the catalogue rejects and no token as unknown", () => {
    expect(tokenSymbolForAnalytics(token("SN 12 alpha", false, true))).toBe("unknown")
    expect(tokenSymbolForAnalytics(null)).toBe("unknown")
  })
})

describe("tokenIdForAnalytics", () => {
  const token = (id: string, isKnown: boolean) =>
    ({ id, __isCustom: !isKnown, __isKnown: isKnown }) as unknown as Token

  it("keeps the id of a chaindata token, long or not", () => {
    expect(tokenIdForAnalytics(token("polkadot:substrate-native", true))).toBe(
      "polkadot:substrate-native"
    )
    const foreignAsset = `polkadot-asset-hub:substrate-foreignassets:N4Ig${"Dghg+".repeat(50)}`
    expect(tokenIdForAnalytics(token(foreignAsset, true))).toBe(foreignAsset)
  })

  it("reports the subnet of a dTAO position, never the validator's address in its id", () => {
    const position = {
      ...token(
        "bittensor:substrate-dtao:64:5E2LP6EnZ54m3wS8s1yPvD5c3xo71kQroBw7aUVK32TKeZ5u",
        true
      ),
      type: "substrate-dtao",
      networkId: "bittensor",
      netuid: 64,
      hotkey: "5E2LP6EnZ54m3wS8s1yPvD5c3xo71kQroBw7aUVK32TKeZ5u",
    } as unknown as Token

    expect(tokenIdForAnalytics(position)).toBe("bittensor:substrate-dtao:64")
  })

  it("hides a user-added token and a missing one", () => {
    expect(
      tokenIdForAnalytics(token("1:evm-erc20:0x1111111111111111111111111111111111111111", false))
    ).toBe("custom")
    expect(tokenIdForAnalytics(null)).toBe("custom")
  })

  it("is unknown for an id the property cannot hold", () => {
    expect(tokenIdForAnalytics(token("polkadot:substrate-tokens:a/b", true))).toBe("unknown")
    expect(tokenIdForAnalytics(token(`polkadot:${"a".repeat(320)}`, true))).toBe("unknown")
  })
})
