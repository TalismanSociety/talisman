import { classifyError } from "@common/analytics/errorCategory"
import { NativeBalanceError } from "@ui/domains/Ethereum/getNativeBalanceError"
import { describe, expect, it } from "vitest"
import {
  classifyFeeEstimationError,
  classifyNativeBalanceError,
  classifySwapError,
  getSwapErrorMessage,
  type SwapConfirmError,
} from "../swap-errors"
import { SwapRouteUnbuildableError } from "../swap-modules/errors"
import { InsufficientGasBalanceError } from "../swap-modules/evm-gas-check"

const mockT = ((key: string, opts?: Record<string, string>) => {
  if (!opts) return key
  return Object.entries(opts).reduce((s, [k, v]) => s.replace(`{{${k}}}`, v), key)
}) as unknown as Parameters<typeof getSwapErrorMessage>[1]

describe("classifySwapError", () => {
  it("returns null for falsy input", () => {
    expect(classifySwapError(null)).toBeNull()
    expect(classifySwapError(undefined)).toBeNull()
  })

  it("returns null for abort errors", () => {
    expect(classifySwapError(new DOMException("Aborted", "AbortError"))).toBeNull()
    expect(classifySwapError(new Error("Aborted"))).toBeNull()
  })

  it("detects stale quote errors", () => {
    expect(classifySwapError(new Error("Please select the quote again"))).toEqual({
      type: "quote-stale",
    })
    expect(classifySwapError(new Error("Quote has expired"))).toEqual({ type: "quote-stale" })
  })

  it("falls back to transaction-craft-error", () => {
    const result = classifySwapError(new Error("Network not supported"))
    expect(result).toEqual({ type: "transaction-craft-error", message: "Network not supported" })
  })

  it("prefers shortMessage on viem-like errors", () => {
    const viemError = { shortMessage: "Execution reverted", message: "long details..." }
    const result = classifySwapError(viemError)
    expect(result).toEqual({ type: "transaction-craft-error", message: "Execution reverted" })
  })

  it("maps InsufficientGasBalanceError to insufficient-fee-balance", () => {
    const error = new InsufficientGasBalanceError(
      "evm-native-42161",
      2_534_600_000_000_000n,
      2_653_076_276_816n
    )
    expect(classifySwapError(error)).toEqual({
      type: "insufficient-fee-balance",
      feeTokenId: "evm-native-42161",
      required: 2_534_600_000_000_000n,
      available: 2_653_076_276_816n,
    })
  })

  it("maps a route the provider cannot build to route-unbuildable", () => {
    expect(classifySwapError(new SwapRouteUnbuildableError("Mayan cannot run this swap"))).toEqual({
      type: "route-unbuildable",
    })
  })
})

describe("classifyFeeEstimationError", () => {
  it("returns null for falsy input", () => {
    expect(classifyFeeEstimationError(null)).toBeNull()
  })

  it("returns null for abort errors", () => {
    expect(classifyFeeEstimationError(new Error("Aborted"))).toBeNull()
  })

  it("classifies as transaction-likely-to-fail", () => {
    const result = classifyFeeEstimationError(new Error("Gas estimation failed"))
    expect(result).toEqual({
      type: "transaction-likely-to-fail",
      message: "Gas estimation failed",
    })
  })
})

describe("native balance checks in swap", () => {
  it("shows the maximum fee message without the likely-to-fail prefix", () => {
    const message = "Not enough ETH for the max fee (0.02 ETH)"
    const error = classifyNativeBalanceError(new NativeBalanceError(message, "insufficient_gas"))
    expect(getSwapErrorMessage(error, mockT)).toBe(message)
    expect(classifyError(error)).toBe("insufficient_gas")
  })

  it("shows an insufficient native balance without the likely-to-fail prefix", () => {
    const message = "Insufficient ETH balance"
    const error = classifyNativeBalanceError(
      new NativeBalanceError(message, "insufficient_balance")
    )
    expect(getSwapErrorMessage(error, mockT)).toBe(message)
    expect(classifyError(error)).toBe("insufficient_balance")
  })

  it("keeps the likely-to-fail prefix for insufficient funds reported by gas estimation", () => {
    const error = classifyFeeEstimationError(
      new Error("insufficient funds for gas * price + value")
    )
    expect(error && getSwapErrorMessage(error, mockT)).toBe(
      "Transaction is likely to fail: insufficient funds for gas * price + value"
    )
  })
})

describe("getSwapErrorMessage", () => {
  it("formats insufficient-swap-balance with symbol", () => {
    const error: SwapConfirmError = { type: "insufficient-swap-balance", tokenId: "sol-native" }
    const msg = getSwapErrorMessage(error, mockT, { tokenSymbol: "SOL" })
    expect(msg).toBe("Insufficient SOL balance")
  })

  it("formats insufficient-swap-balance without symbol", () => {
    const error: SwapConfirmError = { type: "insufficient-swap-balance", tokenId: "sol-native" }
    const msg = getSwapErrorMessage(error, mockT)
    expect(msg).toBe("Insufficient balance")
  })

  it("formats insufficient-fee-balance with symbol", () => {
    const error: SwapConfirmError = {
      type: "insufficient-fee-balance",
      feeTokenId: "sol-native",
      required: 5000n,
      available: 1000n,
    }
    const msg = getSwapErrorMessage(error, mockT, { feeTokenSymbol: "SOL" })
    expect(msg).toBe("Insufficient SOL to pay for transaction fees")
  })

  it("names the network of a fee paid on another network than the source", () => {
    const error: SwapConfirmError = {
      type: "insufficient-fee-balance",
      feeTokenId: "42161:evm-native",
      required: 20000n,
      available: 0n,
    }
    const msg = getSwapErrorMessage(error, mockT, {
      feeTokenSymbol: "ETH",
      feeNetworkName: "Arbitrum One",
    })
    expect(msg).toBe("Insufficient ETH on Arbitrum One to pay for transaction fees")
  })

  it("formats insufficient-fee-balance without symbol", () => {
    const error: SwapConfirmError = {
      type: "insufficient-fee-balance",
      feeTokenId: "sol-native",
      required: 5000n,
      available: 1000n,
    }
    const msg = getSwapErrorMessage(error, mockT)
    expect(msg).toBe("Insufficient balance to pay for transaction fees")
  })

  it("formats transaction-craft-error", () => {
    const error: SwapConfirmError = {
      type: "transaction-craft-error",
      message: "Network not supported",
    }
    expect(getSwapErrorMessage(error, mockT)).toBe("Network not supported")
  })

  it("formats transaction-likely-to-fail", () => {
    const error: SwapConfirmError = {
      type: "transaction-likely-to-fail",
      message: "Gas estimation failed",
    }
    expect(getSwapErrorMessage(error, mockT)).toBe(
      "Transaction is likely to fail: Gas estimation failed"
    )
  })

  it("formats quote-stale", () => {
    const error: SwapConfirmError = { type: "quote-stale" }
    expect(getSwapErrorMessage(error, mockT)).toBe(
      "Quote has expired. Please go back and get a new quote."
    )
  })
})
