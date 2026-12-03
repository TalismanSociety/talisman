import type { TokenRatesList } from "@talismn/token-rates"
import BigNumber from "bignumber.js"
import { describe, expect, it } from "vitest"
import { getAmountsBeforeFees, getDeductedFees, getValueAfterFees } from "../hooks/quote-sorting"
import type { NonEmpty, QuoteFee, QuoteLeg } from "../swap-modules/common.swap-module"

const USDC = "1:erc20:0xusdc"
const ETH = "1:evm-native"
const DOT = "polkadot:substrate-native"
const TAO = "bittensor:substrate-native"

const decimals = { from: 6, to: 18 }

const leg = (fees: QuoteFee[], overrides: Partial<QuoteLeg> = {}): QuoteLeg => ({
  protocol: "lifi",
  fromTokenId: USDC,
  toTokenId: ETH,
  signer: null,
  recipient: null,
  inputAmount: 1_000_000_000n,
  outputAmount: 300_000_000_000_000_000n,
  fees,
  timeInSec: 60,
  ...overrides,
})

const fee = (tokenId: string, amount: string, flags: Partial<QuoteFee> = {}): QuoteFee => ({
  name: "Fee",
  tokenId,
  amount: BigNumber(amount),
  ...flags,
})

const rates = (prices: Record<string, Record<string, number>>): TokenRatesList =>
  Object.fromEntries(
    Object.entries(prices).map(([tokenId, byCurrency]) => [
      tokenId,
      Object.fromEntries(
        Object.entries(byCurrency).map(([currency, price]) => [currency, { price }])
      ),
    ])
  ) as unknown as TokenRatesList

describe("getAmountsBeforeFees", () => {
  it("keeps the amounts when no fee is deducted", () => {
    const legs: NonEmpty<QuoteLeg> = [
      leg([fee(ETH, "0.001", { gas: true }), fee(ETH, "0.002", { additional: true })]),
    ]

    expect(getAmountsBeforeFees(legs, decimals, rates({}))).toEqual({
      input: 1_000_000_000n,
      output: 300_000_000_000_000_000n,
    })
  })

  it("takes a fee in the input token out of the input", () => {
    expect(getAmountsBeforeFees([leg([fee(USDC, "3")])], decimals, rates({}))).toEqual({
      input: 997_000_000n,
      output: 300_000_000_000_000_000n,
    })
  })

  it("adds a fee in the output token back to the output", () => {
    expect(getAmountsBeforeFees([leg([fee(ETH, "0.001")])], decimals, rates({}))).toEqual({
      input: 1_000_000_000n,
      output: 301_000_000_000_000_000n,
    })
  })

  it("converts a fee in a third token into the output token at USD prices", () => {
    const prices = rates({ [DOT]: { usd: 5 }, [ETH]: { usd: 2500 } })

    expect(getAmountsBeforeFees([leg([fee(DOT, "2")])], decimals, prices)).toEqual({
      input: 1_000_000_000n,
      output: 304_000_000_000_000_000n,
    })
  })

  it("skips a fee in a third token without a price for it or for the output token", () => {
    const legs: NonEmpty<QuoteLeg> = [leg([fee(DOT, "2"), fee(USDC, "3")])]
    const expected = { input: 997_000_000n, output: 300_000_000_000_000_000n }

    expect(getAmountsBeforeFees(legs, decimals, rates({ [ETH]: { usd: 2500 } }))).toEqual(expected)
    expect(getAmountsBeforeFees(legs, decimals, rates({ [DOT]: { usd: 5 } }))).toEqual(expected)
  })

  it("reads a route from its first input to its last output, with every leg's fees", () => {
    const legs: [QuoteLeg, QuoteLeg] = [
      leg([fee(USDC, "3"), fee(TAO, "0.01")], { toTokenId: TAO, outputAmount: 3_000_000_000n }),
      leg([fee(ETH, "0.001"), fee(TAO, "0.001", { gas: true })], {
        fromTokenId: TAO,
        inputAmount: 3_000_000_000n,
      }),
    ]
    const prices = rates({ [TAO]: { usd: 250 }, [ETH]: { usd: 2500 } })

    expect(getAmountsBeforeFees(legs, decimals, prices)).toEqual({
      input: 997_000_000n,
      output: 302_000_000_000_000_000n,
    })
  })
})

describe("getDeductedFees", () => {
  it("keeps the fees above zero that are not paid on top", () => {
    const deducted = fee(USDC, "3")

    expect(
      getDeductedFees([
        deducted,
        fee(USDC, "0"),
        fee(ETH, "0.001", { gas: true }),
        fee(ETH, "0.002", { additional: true }),
      ])
    ).toEqual([deducted])
  })
})

describe("getValueAfterFees", () => {
  const output = { tokenId: ETH, decimals: 18, planck: 100_000_000_000_000_000n }

  it("takes the fees paid on top off the received value, in the given currency", () => {
    const prices = rates({ [ETH]: { eur: 2000, usd: 2500 }, [DOT]: { eur: 4, usd: 5 } })
    const value = getValueAfterFees(output, [fee(DOT, "2"), fee(ETH, "0.01")], prices, "eur")

    expect(value?.received.toString()).toBe("200")
    expect(value?.fees.toString()).toBe("28")
    expect(value?.net.toString()).toBe("172")
  })

  it("subtracts without floating point residue", () => {
    const prices = rates({ [ETH]: { usd: 3 }, [DOT]: { usd: 1 } })
    const value = getValueAfterFees(
      output,
      [fee(DOT, "0.1", { gas: true }), fee(DOT, "0.2", { additional: true })],
      prices,
      "usd"
    )

    expect(value?.net.isZero()).toBe(true)
  })

  it("is null without a price for the output token or for a fee", () => {
    expect(getValueAfterFees(output, [], rates({}), "usd")).toBeNull()
    expect(
      getValueAfterFees(output, [fee(DOT, "1")], rates({ [ETH]: { usd: 2500 } }), "usd")
    ).toBeNull()
  })
})
