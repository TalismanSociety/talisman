import { describe, expect, it } from "vitest"

import {
  assertDepositAmountWithinInput,
  assertNativeValueWithinInput,
  planckToNumberRoundedDown,
} from "../provider-transaction-guards"

describe("planckToNumberRoundedDown", () => {
  it("keeps an amount that a number holds exactly", () => {
    expect(planckToNumberRoundedDown(1_190_000_000_000_000_000_000n, 18)).toBe(1190)
    expect(planckToNumberRoundedDown(1_500_000n, 6)).toBe(1.5)
  })

  it("keeps an amount with more digits than rounding down keeps, when its number is not above it", () => {
    expect(planckToNumberRoundedDown(2_450_620_985_010_858_000_000_000n, 18)).toBe(
      2_450_620.985010858
    )
  })

  it("rounds down to digits that a number holds exactly", () => {
    expect(planckToNumberRoundedDown(9_007_199_254_740_995n, 0)).toBe(9_007_199_254_740_990)
  })

  it("never rounds a full-precision balance up past what the user entered", () => {
    const fromAmount = 1_189_999_999_999_999_999_999n
    const decimals = 18

    const amount = planckToNumberRoundedDown(fromAmount, decimals)

    expect(amount).toBeLessThan(1190)
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: amount, fromAmount, decimals })
    ).not.toThrow()
  })
})

describe("assertDepositAmountWithinInput", () => {
  // 1.5 tokens with 18 decimals
  const fromAmount = 1_500_000_000_000_000_000n
  const decimals = 18

  it("accepts the exact amount the user entered", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: 1.5, fromAmount, decimals })
    ).not.toThrow()
  })

  it("accepts a smaller amount", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: 1.4999, fromAmount, decimals })
    ).not.toThrow()
  })

  it("rejects an amount larger than the user entered", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: 1.500001, fromAmount, decimals })
    ).toThrow("Quote changed")
  })

  it("rejects a wildly larger amount", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: 1000, fromAmount, decimals })
    ).toThrow("Quote changed")
  })

  it("rejects a non-numeric amount instead of comparing false", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: "not a number", fromAmount, decimals })
    ).toThrow("Quote changed")
  })

  it("rejects NaN and Infinity", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: Number.NaN, fromAmount, decimals })
    ).toThrow("Quote changed")
    expect(() =>
      assertDepositAmountWithinInput({
        depositAmount: Number.POSITIVE_INFINITY,
        fromAmount,
        decimals,
      })
    ).toThrow("Quote changed")
  })

  it("rejects a negative amount", () => {
    expect(() =>
      assertDepositAmountWithinInput({ depositAmount: -1, fromAmount, decimals })
    ).toThrow("Quote changed")
  })

  it("compares against the user amount at full precision", () => {
    // 6 decimals — a value one unit above the input must not survive float rounding
    expect(() =>
      assertDepositAmountWithinInput({
        depositAmount: "1000.000001",
        fromAmount: 1_000_000_000n,
        decimals: 6,
      })
    ).toThrow("Quote changed")
  })
})

describe("assertNativeValueWithinInput", () => {
  const fromAmount = 1_000_000_000_000_000_000n

  it("accepts a native swap spending exactly the entered amount", () => {
    expect(() =>
      assertNativeValueWithinInput({ value: fromAmount, fromAmount, isNativeInput: true })
    ).not.toThrow()
  })

  it("accepts a native swap spending less", () => {
    expect(() =>
      assertNativeValueWithinInput({ value: fromAmount - 1n, fromAmount, isNativeInput: true })
    ).not.toThrow()
  })

  it("rejects a native swap spending more than the entered amount", () => {
    expect(() =>
      assertNativeValueWithinInput({ value: fromAmount + 1n, fromAmount, isNativeInput: true })
    ).toThrow("Unexpected transaction amount")
  })

  it("accepts an erc20 swap carrying no native value", () => {
    expect(() =>
      assertNativeValueWithinInput({ value: 0n, fromAmount, isNativeInput: false })
    ).not.toThrow()
  })

  it("rejects an erc20 swap carrying any native value", () => {
    expect(() =>
      assertNativeValueWithinInput({ value: 1n, fromAmount, isNativeInput: false })
    ).toThrow("Unexpected transaction amount")
  })

  describe("with an additional native fee", () => {
    const additionalNativeValue = 1_000n

    it("lets a native swap carry the entered amount plus the fee", () => {
      expect(() =>
        assertNativeValueWithinInput({
          value: fromAmount + additionalNativeValue,
          fromAmount,
          isNativeInput: true,
          additionalNativeValue,
        })
      ).not.toThrow()
    })

    it("rejects a native swap spending more than the entered amount plus the fee", () => {
      expect(() =>
        assertNativeValueWithinInput({
          value: fromAmount + additionalNativeValue + 1n,
          fromAmount,
          isNativeInput: true,
          additionalNativeValue,
        })
      ).toThrow("Unexpected transaction amount")
    })

    it("requires an erc20 swap to carry exactly the fee", () => {
      expect(() =>
        assertNativeValueWithinInput({
          value: additionalNativeValue,
          fromAmount,
          isNativeInput: false,
          additionalNativeValue,
        })
      ).not.toThrow()
      expect(() =>
        assertNativeValueWithinInput({
          value: additionalNativeValue + 1n,
          fromAmount,
          isNativeInput: false,
          additionalNativeValue,
        })
      ).toThrow("Unexpected transaction amount")
    })

    it("rejects a negative value or a negative fee", () => {
      expect(() =>
        assertNativeValueWithinInput({
          value: -1n,
          fromAmount,
          isNativeInput: true,
          additionalNativeValue,
        })
      ).toThrow("Unexpected transaction amount")
      expect(() =>
        assertNativeValueWithinInput({
          value: 0n,
          fromAmount,
          isNativeInput: false,
          additionalNativeValue: -1n,
        })
      ).toThrow("Unexpected transaction amount")
    })
  })
})
