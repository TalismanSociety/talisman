import { classifyError } from "@common/analytics/errorCategory"
import type { TFunction } from "i18next"
import { parseEther, parseGwei, type TransactionRequest } from "viem"
import { describe, expect, it } from "vitest"

import { getNativeBalanceError } from "./getNativeBalanceError"

const t = ((key: string, opts: Record<string, string> = {}) =>
  key.replace(/{{(\w+)}}/g, (_, name: string) => opts[name] ?? "")) as unknown as TFunction

const ETH = { symbol: "ETH", decimals: 18 }

const eip1559Tx = (overrides: Partial<TransactionRequest> = {}) =>
  ({
    type: "eip1559",
    gas: 10_000_000n,
    maxFeePerGas: parseGwei("2"),
    maxPriorityFeePerGas: parseGwei("1"),
    value: 0n,
    ...overrides,
  }) as TransactionRequest

describe("getNativeBalanceError", () => {
  it("allows a transaction the balance covers at the maximum fee", () => {
    expect(getNativeBalanceError(eip1559Tx(), parseEther("0.02"), ETH, t)).toBeNull()
  })

  it("reports a value above the balance as an insufficient balance", () => {
    const error = getNativeBalanceError(
      eip1559Tx({ value: parseEther("1") }),
      parseEther("0.5"),
      ETH,
      t
    )

    expect(error?.message).toBe("Insufficient ETH balance")
    expect(classifyError(error)).toBe("insufficient_balance")
  })

  it("names the maximum fee and the amount to add when only the maximum fee is out of reach", () => {
    const error = getNativeBalanceError(eip1559Tx(), parseEther("0.0056"), ETH, t)

    expect(error?.message).toBe(
      "Your balance must cover the maximum network fee of 0.02 ETH, even if the actual fee is lower. Add at least 0.0144 ETH to continue."
    )
    expect(classifyError(error)).toBe("insufficient_gas")
  })

  it("rounds the amount to add up so that adding it is enough", () => {
    const error = getNativeBalanceError(eip1559Tx(), parseEther("0.00559"), ETH, t)

    expect(error?.message).toContain("Add at least 0.0145 ETH")
  })

  it("rounds a shortfall below the displayed precision up to the smallest shown amount", () => {
    const error = getNativeBalanceError(eip1559Tx(), parseEther("0.02") - 1n, ETH, t)

    expect(error?.message).toContain("Add at least 0.0001 ETH")
  })

  it("leaves the value out of the maximum fee but counts it in the amount to add", () => {
    const error = getNativeBalanceError(
      eip1559Tx({ value: parseEther("0.5") }),
      parseEther("0.51"),
      ETH,
      t
    )

    expect(error?.message).toBe(
      "Your balance must cover the maximum network fee of 0.02 ETH, even if the actual fee is lower. Add at least 0.01 ETH to continue."
    )
  })

  it("uses the gas price as the maximum fee of a legacy transaction", () => {
    const legacyTx = {
      type: "legacy",
      gas: 21_000n,
      gasPrice: parseGwei("100"),
      value: 0n,
    } as TransactionRequest

    const error = getNativeBalanceError(legacyTx, parseEther("0.001"), ETH, t)

    expect(error?.message).toBe(
      "Your balance must cover the maximum network fee of 0.0021 ETH, even if the actual fee is lower. Add at least 0.0011 ETH to continue."
    )
  })
})
