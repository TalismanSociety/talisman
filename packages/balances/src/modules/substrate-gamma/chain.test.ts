import { describe, expect, it } from "vitest"

import { RECORDINGS, recordedDeposits } from "./__fixtures__/fakeGammaChain"
import { refills, toGammaDeposit, toStoredGammaDeposit } from "./chain"

/**
 * Finney gamma deposits at three blocks, with the spendable amount `get_gamma_deposit` reported
 * for each. Spec 497 computes it as 498 does, and its blocks hold the refilling deposits that
 * spec 498 has not had yet.
 */
const deposits = RECORDINGS.flatMap(recordedDeposits).map(({ value, ...deposit }) => ({
  ...deposit,
  stored: toStoredGammaDeposit(value),
}))

describe("toGammaDeposit on recorded deposits", () => {
  it("covers uncapped, paused, capped, refilling and below-minimum deposits", () => {
    const capped = deposits.filter(({ stored }) => stored.dailySpendCap)
    expect({
      deposits: deposits.length,
      uncapped: deposits.length - capped.length,
      capped: capped.length,
      paused: capped.filter(({ stored }) => stored.dailySpendCap?.cap === 0n).length,
      spendableBelowBalance: deposits.filter(
        ({ stored, runtimeSpendable }) => runtimeSpendable < stored.balance
      ).length,
      refilling: capped.filter(({ stored, now }) => refills(stored, now)).length,
      belowMinimum: deposits.filter(
        ({ stored, runtimeSpendable }) =>
          runtimeSpendable === 0n && stored.balance > 0n && !!stored.dailySpendCap?.cap
      ).length,
    }).toEqual({
      deposits: 126,
      uncapped: 20,
      capped: 106,
      paused: 8,
      spendableBelowBalance: 17,
      refilling: 3,
      belowMinimum: 1,
    })
  })

  it("reports the spendable amount the runtime reported for every deposit", () => {
    const differing = deposits.flatMap(({ netuid, hotkey, now, stored, runtimeSpendable }) => {
      const { spendable } = toGammaDeposit(hotkey, stored, now)
      return spendable === runtimeSpendable
        ? []
        : [[netuid, hotkey, now, spendable, runtimeSpendable]]
    })
    expect(differing).toEqual([])
  })
})
