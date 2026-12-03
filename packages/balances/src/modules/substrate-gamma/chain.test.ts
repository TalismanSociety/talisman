import { parseMetadataRpc } from "@talismn/scale"
import { describe, expect, it } from "vitest"

import { fixtureHex, fixtureJson } from "./__fixtures__"
import { refills, toGammaDeposit, toStoredGammaDeposit } from "./chain"

/**
 * Every finney gamma deposit at one block, with the spendable amount `get_gamma_deposit`
 * reported for it. Spec 497 computes it as 498 does, and its blocks hold the refilling deposits
 * that spec 498 has not had yet.
 */
const RECORDINGS = [
  "spendable.498.9639836.json.gz",
  "spendable.497.9597631.json.gz",
  "spendable.497.9606570.json.gz",
]

const deposits = RECORDINGS.flatMap((name) => {
  const { specVersion, now, deposits } = fixtureJson<{
    specVersion: number
    now: number
    deposits: { key: string; value: string; spendable: string }[]
  }>(name)
  const storage = parseMetadataRpc(
    fixtureHex(`metadata-${specVersion}.scale.gz`)
  ).builder.buildStorage("SubtensorModule", "GammaDeposits")
  return deposits.map(({ key, value, spendable }) => {
    const [netuid, hotkey] = storage.keys.dec(key) as [number, string]
    return {
      netuid,
      hotkey,
      now: BigInt(now),
      stored: toStoredGammaDeposit(storage.value.dec(value)),
      runtimeSpendable: BigInt(spendable),
    }
  })
})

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
      deposits: 566,
      uncapped: 460,
      capped: 106,
      paused: 8,
      spendableBelowBalance: 17,
      refilling: 3,
      belowMinimum: 1,
    })
  })

  it("reports the spendable amount the runtime reported for every deposit", () => {
    const differing = deposits.flatMap(({ netuid, hotkey, now, stored, runtimeSpendable }) => {
      const { spendable } = toGammaDeposit(netuid, hotkey, stored, now)
      return spendable === runtimeSpendable
        ? []
        : [[netuid, hotkey, now, spendable, runtimeSpendable]]
    })
    expect(differing).toEqual([])
  })
})
