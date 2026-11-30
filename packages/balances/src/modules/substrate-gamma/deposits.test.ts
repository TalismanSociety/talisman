import { subGammaTokenId } from "@talismn/chaindata-provider"
import { describe, expect, it } from "vitest"

import { Balance } from "../../classes/Balance"
import { getValueId } from "../../types"
import type { GammaDeposit } from "./chain"
import { getGammaDeposits, getGammaLent, getGammaSpendable, toGammaBalance } from "./deposits"

const COLDKEY = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const HOTKEY_A = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const HOTKEY_B = "5CiVZ2VFrM7N6dmkCbnhrq6jaCp75jxMADAqPo1hv5oizGnt"
const HOTKEY_C = "5GpE6BzryYDYxfnhjbQWWCj7Th1B9ak2ztoo5hBC9HEnwhUi"

describe("gamma deposits", () => {
  it("round-trips open, capped and paused deposits", () => {
    const deposits: GammaDeposit[] = [
      { netuid: 25, hotkey: HOTKEY_A, balance: 300n, spendable: 300n, dailySpendCap: null },
      { netuid: 25, hotkey: HOTKEY_B, balance: 200n, spendable: 50n, dailySpendCap: 50n },
      { netuid: 25, hotkey: HOTKEY_C, balance: 100n, spendable: 0n, dailySpendCap: 0n },
    ]

    const json = toGammaBalance(COLDKEY, subGammaTokenId("bittensor", 25), deposits, new Map())
    if (!json) throw new Error("expected a balance")
    const balance = new Balance(json)

    expect(getGammaDeposits(json, [COLDKEY])).toEqual([
      {
        hotkey: HOTKEY_A,
        balance: 300n,
        spendable: 300n,
        dailySpendCap: null,
        status: "open",
        ownership: "balance",
      },
      {
        hotkey: HOTKEY_B,
        balance: 200n,
        spendable: 50n,
        dailySpendCap: 50n,
        status: "capped",
        ownership: "balance",
      },
      {
        hotkey: HOTKEY_C,
        balance: 100n,
        spendable: 0n,
        dailySpendCap: 0n,
        status: "paused",
        ownership: "balance",
      },
    ])
    expect(getGammaSpendable(json)).toBe(350n)
    expect({
      networkId: json.networkId,
      source: json.source,
      total: balance.total.planck,
      free: balance.free.planck,
      transferable: balance.transferable.planck,
    }).toEqual({
      networkId: "bittensor",
      source: "substrate-gamma",
      total: 600n,
      free: 0n,
      transferable: 0n,
    })
  })

  it("keeps only the funded deposits of a subnet", () => {
    const json = toGammaBalance(
      COLDKEY,
      subGammaTokenId("bittensor", 51),
      [
        { netuid: 51, hotkey: HOTKEY_A, balance: 0n, spendable: 0n, dailySpendCap: null },
        { netuid: 51, hotkey: HOTKEY_B, balance: 5n, spendable: 5n, dailySpendCap: null },
      ],
      new Map()
    )
    if (!json) throw new Error("expected a balance")

    expect(getGammaDeposits(json, [COLDKEY])).toEqual([
      {
        hotkey: HOTKEY_B,
        balance: 5n,
        spendable: 5n,
        dailySpendCap: null,
        status: "open",
        ownership: "balance",
      },
    ])
  })

  it("gives two deposits on one subnet distinct value ids", () => {
    const json = toGammaBalance(
      COLDKEY,
      subGammaTokenId("bittensor", 80),
      [
        { netuid: 80, hotkey: HOTKEY_A, balance: 10n, spendable: 10n, dailySpendCap: null },
        { netuid: 80, hotkey: HOTKEY_B, balance: 20n, spendable: 20n, dailySpendCap: null },
      ],
      new Map()
    )

    expect(json?.values.map(getValueId)).toEqual([
      "gamma-deposit:5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns::reserved::::",
      "gamma-deposit:5CiVZ2VFrM7N6dmkCbnhrq6jaCp75jxMADAqPo1hv5oizGnt::reserved::::",
    ])
  })

  it("sums the lent deposits of a balance", () => {
    const json = toGammaBalance(
      COLDKEY,
      subGammaTokenId("bittensor", 117),
      [
        { netuid: 117, hotkey: HOTKEY_A, balance: 300n, spendable: 300n, dailySpendCap: null },
        { netuid: 117, hotkey: HOTKEY_B, balance: 200n, spendable: 200n, dailySpendCap: null },
        { netuid: 117, hotkey: HOTKEY_C, balance: 100n, spendable: 100n, dailySpendCap: null },
      ],
      new Map([
        [HOTKEY_A, OTHER_COLDKEY],
        [HOTKEY_B, COLDKEY],
        [HOTKEY_C, OTHER_COLDKEY],
      ])
    )
    if (!json) throw new Error("expected a balance")

    expect(getGammaLent(json, [COLDKEY])).toBe(400n)
    expect(getGammaLent(json, [COLDKEY, OTHER_COLDKEY])).toBe(0n)
  })
})

const OTHER_COLDKEY = "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6"
const COLDKEY_PREFIX_0 = "14jL4Lti34TTbuPmKvi9zMNp8Eg63GgXft2xqMvJPHPY8NNY"
const OTHER_COLDKEY_PREFIX_0 = "1416MsiGFhNq32tLNk7DRpDa7jjAtMdqGXkrk3nzCuMHsGzh"
const ACCOUNT = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"

describe("gamma deposit ownership", () => {
  it.each([
    ["linked to no coldkey", undefined, [ACCOUNT], "balance"],
    ["linked to the funding coldkey", COLDKEY, [ACCOUNT], "balance"],
    ["linked to the funding coldkey in another encoding", COLDKEY_PREFIX_0, [ACCOUNT], "balance"],
    ["linked to a coldkey outside the wallet", OTHER_COLDKEY, [ACCOUNT], "lent"],
    ["linked to a coldkey outside an empty wallet", OTHER_COLDKEY, [], "lent"],
    ["linked to a wallet account", OTHER_COLDKEY, [ACCOUNT, OTHER_COLDKEY], "balance"],
    [
      "linked to a wallet account in another encoding",
      OTHER_COLDKEY,
      [OTHER_COLDKEY_PREFIX_0],
      "balance",
    ],
    ["itself a wallet account", OTHER_COLDKEY, [ACCOUNT, HOTKEY_A], "balance"],
  ] as const)(
    "classifies a deposit whose API key is %s as %s",
    (_, hotkeyOwner, walletAddresses, ownership) => {
      const json = toGammaBalance(
        COLDKEY,
        subGammaTokenId("bittensor", 117),
        [{ netuid: 117, hotkey: HOTKEY_A, balance: 10n, spendable: 10n, dailySpendCap: null }],
        new Map(hotkeyOwner ? [[HOTKEY_A, hotkeyOwner]] : [])
      )
      if (!json) throw new Error("expected a balance")

      expect(getGammaDeposits(json, walletAddresses).map((deposit) => deposit.ownership)).toEqual([
        ownership,
      ])
      expect(getGammaLent(json, walletAddresses)).toBe(ownership === "lent" ? 10n : 0n)
    }
  )

  it("classifies every deposit as balance when the owners are unknown", () => {
    const json = toGammaBalance(
      COLDKEY,
      subGammaTokenId("bittensor", 117),
      [{ netuid: 117, hotkey: HOTKEY_A, balance: 10n, spendable: 10n, dailySpendCap: null }],
      new Map()
    )
    if (!json) throw new Error("expected a balance")

    expect(json.values.map(({ meta }) => meta)).toEqual([
      { type: "gamma-deposit", hotkey: HOTKEY_A, spendable: "10", dailySpendCap: null },
    ])
    expect(getGammaDeposits(json, []).map((deposit) => deposit.ownership)).toEqual(["balance"])
  })
})
