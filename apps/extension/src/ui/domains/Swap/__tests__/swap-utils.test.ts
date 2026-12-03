import { describe, expect, it } from "vitest"

import {
  formatSwapExchangeRate,
  getAmountRefusal,
  parseUserInputToPlanck,
  parseUserInputToPlanckOrUndefined,
} from "../swap-utils"

describe("parseUserInputToPlanck", () => {
  it("parses whole number", () => {
    expect(parseUserInputToPlanck("1", 18)).toBe(1_000_000_000_000_000_000n)
  })

  it("parses trailing decimal point (e.g. '0.')", () => {
    expect(parseUserInputToPlanck("0.", 18)).toBe(0n)
    expect(parseUserInputToPlanck("5.", 18)).toBe(5_000_000_000_000_000_000n)
  })

  it("parses complex decimal", () => {
    expect(parseUserInputToPlanck("1.001", 18)).toBe(1_001_000_000_000_000_000n)
  })

  it("truncates fractional digits exceeding decimals", () => {
    // 4 decimals: "1.123456" → "1.1234" → 11234n
    expect(parseUserInputToPlanck("1.123456", 4)).toBe(11234n)
  })

  it("handles zero decimals", () => {
    expect(parseUserInputToPlanck("42", 0)).toBe(42n)
  })

  it("throws on invalid character", () => {
    expect(() => parseUserInputToPlanck("1.2a", 18)).toThrow("Invalid character")
  })

  it("throws on multiple decimal points", () => {
    expect(() => parseUserInputToPlanck("1.2.3", 18)).toThrow("More than one separator")
  })
})

describe("parseUserInputToPlanckOrUndefined", () => {
  it("returns bigint for valid input", () => {
    expect(parseUserInputToPlanckOrUndefined("0.1", 18)).toBe(100_000_000_000_000_000n)
  })

  it("returns undefined for invalid input", () => {
    expect(parseUserInputToPlanckOrUndefined("abc", 18)).toBeUndefined()
  })

  it("returns 0n for '0'", () => {
    expect(parseUserInputToPlanckOrUndefined("0", 18)).toBe(0n)
  })
})

describe("getAmountRefusal", () => {
  it("returns what a provider says about the amount it accepts, as written", () => {
    expect(getAmountRefusal(["Bittensor can unstake at most 40 α"])).toBe(
      "Bittensor can unstake at most 40 α"
    )
    expect(
      getAmountRefusal([
        "Failed to fetch",
        "Bittensor closes stakes worth less than 0.02 TAO. Unstake everything, or at most 48.99 α.",
      ])
    ).toBe(
      "Bittensor closes stakes worth less than 0.02 TAO. Unstake everything, or at most 48.99 α."
    )
  })

  it("keeps the full-exit refusal, which names no amount", () => {
    expect(
      getAmountRefusal(["Bittensor closes stakes worth less than 0.02 TAO. Unstake everything."])
    ).toBe("Bittensor closes stakes worth less than 0.02 TAO. Unstake everything.")
  })

  it("has nothing to say about other errors", () => {
    expect(getAmountRefusal(["Failed to fetch", "Bittensor minimum is 0.002 TAO"])).toBeNull()
  })
})

describe("formatSwapExchangeRate", () => {
  const rate = (fromAmount: bigint, outputAmountBN: bigint) =>
    formatSwapExchangeRate({
      fromAmount,
      fromDecimals: 6,
      fromSymbol: "USDC",
      toDecimals: 18,
      toSymbol: "ETH",
      outputAmountBN,
    })

  it("formats one input unit in output units", () => {
    expect(rate(10_000_000n, 3_000_000_000_000_000n)).toBe("1 USDC = 0.000300 ETH")
  })

  it("has no rate when fees take the whole input or more", () => {
    expect(rate(0n, 3_000_000_000_000_000n)).toBeUndefined()
    expect(rate(-1_000_000n, 300_000_000_000_000n)).toBeUndefined()
  })
})
