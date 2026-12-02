import { subGammaTokenId } from "@talismn/chaindata-provider"
import { describe, expect, it } from "vitest"

import { Balance } from "../../classes/Balance"
import { getRawTotalPlanck } from "../../classes/rawBalance"
import { getValueId } from "../../types"
import type { GammaDeposit } from "./chain"
import { getGammaBorrowed, getGammaDeposits, toGammaBalance } from "./deposits"

const COLDKEY = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const HOTKEY_A = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const HOTKEY_B = "5CiVZ2VFrM7N6dmkCbnhrq6jaCp75jxMADAqPo1hv5oizGnt"
const HOTKEY_C = "5GpE6BzryYDYxfnhjbQWWCj7Th1B9ak2ztoo5hBC9HEnwhUi"

const funded = (
  hotkey: string,
  balance: bigint,
  { netuid = 25, spendable = balance, dailySpendCap = null as bigint | null } = {}
): GammaDeposit => ({ netuid, hotkey, coldkey: COLDKEY, balance, spendable, dailySpendCap })

describe("gamma deposits", () => {
  it("round-trips open, capped and paused deposits", () => {
    const deposits = [
      funded(HOTKEY_A, 300n),
      funded(HOTKEY_B, 200n, { spendable: 50n, dailySpendCap: 50n }),
      funded(HOTKEY_C, 100n, { spendable: 0n, dailySpendCap: 0n }),
    ]

    const json = toGammaBalance(COLDKEY, subGammaTokenId("bittensor", 25), deposits, null, null)
    if (!json) throw new Error("expected a balance")
    const balance = new Balance(json)

    expect(getGammaDeposits(json)).toEqual([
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
    expect(getGammaBorrowed(json)).toBeNull()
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
      [funded(HOTKEY_A, 0n, { netuid: 51 }), funded(HOTKEY_B, 5n, { netuid: 51 })],
      null,
      null
    )
    if (!json) throw new Error("expected a balance")

    expect(getGammaDeposits(json)).toEqual([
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
      [funded(HOTKEY_A, 10n, { netuid: 80 }), funded(HOTKEY_B, 20n, { netuid: 80 })],
      null,
      null
    )

    expect(json?.values.map(getValueId)).toEqual([
      "gamma-deposit:5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns::reserved::::",
      "gamma-deposit:5CiVZ2VFrM7N6dmkCbnhrq6jaCp75jxMADAqPo1hv5oizGnt::reserved::::",
    ])
  })
})

// the operator's finney deposits on subnet 51: all three keys are linked to no coldkey
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const BORROWER_A = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const BORROWER_B = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"
const SN51 = subGammaTokenId("bittensor", 51)
const lenderDeposit = (hotkey: string, balance: bigint): GammaDeposit => ({
  netuid: 51,
  hotkey,
  coldkey: LENDER,
  balance,
  spendable: balance,
  dailySpendCap: null,
})
const LENDER_DEPOSITS = [
  lenderDeposit(LENDER, 204530599n),
  lenderDeposit(BORROWER_A, 198130878n),
  lenderDeposit(BORROWER_B, 198302656n),
]

const OTHER_COLDKEY = "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6"
const COLDKEY_PREFIX_0 = "14jL4Lti34TTbuPmKvi9zMNp8Eg63GgXft2xqMvJPHPY8NNY"
const HOTKEY_A_PREFIX_0 = "13u4R9UgsQGBomNtYSjDcJva3zUab7biMEKAELJmpKWKvsMz"

describe("gamma deposit ownership", () => {
  it("shows the lender's own key as balance and its unlinked borrowers' keys as lent", () => {
    const json = toGammaBalance(LENDER, SN51, LENDER_DEPOSITS, new Map(), null)
    if (!json) throw new Error("expected a balance")

    expect(
      getGammaDeposits(json).map(({ hotkey, balance, ownership }) => [hotkey, balance, ownership])
    ).toEqual([
      [LENDER, 204530599n, "balance"],
      [BORROWER_A, 198130878n, "lent"],
      [BORROWER_B, 198302656n, "lent"],
    ])
    expect(new Balance(json).total.planck).toBe(204530599n + 198130878n + 198302656n)
  })

  it.each([
    ["the account itself", HOTKEY_A, HOTKEY_A, OTHER_COLDKEY, "balance"],
    ["the account in another encoding", HOTKEY_A, HOTKEY_A_PREFIX_0, OTHER_COLDKEY, "balance"],
    ["linked to the account", HOTKEY_A, COLDKEY, COLDKEY, "balance"],
    ["linked to the account in another encoding", HOTKEY_A, COLDKEY, COLDKEY_PREFIX_0, "balance"],
    ["linked to another coldkey", HOTKEY_A, COLDKEY, OTHER_COLDKEY, "lent"],
    ["linked to no coldkey", HOTKEY_A, COLDKEY, null, "lent"],
  ] as const)(
    "classifies a deposit whose key is %s",
    (_, hotkey, account, hotkeyOwner, ownership) => {
      const json = toGammaBalance(
        account,
        subGammaTokenId("bittensor", 117),
        [{ ...funded(hotkey, 10n, { netuid: 117 }), coldkey: account }],
        new Map(hotkeyOwner ? [[hotkey, hotkeyOwner]] : []),
        null
      )
      if (!json) throw new Error("expected a balance")

      expect(getGammaDeposits(json).map((deposit) => deposit.ownership)).toEqual([ownership])
    }
  )

  it("classifies every deposit as balance when the owner read did not happen", () => {
    const json = toGammaBalance(LENDER, SN51, LENDER_DEPOSITS, null, null)
    if (!json) throw new Error("expected a balance")

    expect(json.values.map(({ meta }) => meta)).toEqual([
      { type: "gamma-deposit", hotkey: LENDER, spendable: "204530599", dailySpendCap: null },
      { type: "gamma-deposit", hotkey: BORROWER_A, spendable: "198130878", dailySpendCap: null },
      { type: "gamma-deposit", hotkey: BORROWER_B, spendable: "198302656", dailySpendCap: null },
    ])
    expect(getGammaDeposits(json).map((deposit) => deposit.ownership)).toEqual([
      "balance",
      "balance",
      "balance",
    ])
  })

  it("records a key linked to no coldkey as null and a linked key as its owner", () => {
    const json = toGammaBalance(
      COLDKEY,
      subGammaTokenId("bittensor", 117),
      [funded(HOTKEY_A, 10n, { netuid: 117 }), funded(HOTKEY_B, 20n, { netuid: 117 })],
      new Map([[HOTKEY_B, OTHER_COLDKEY]]),
      null
    )

    expect(json?.values.map(({ meta }) => (meta as { hotkeyOwner: unknown }).hotkeyOwner)).toEqual([
      null,
      OTHER_COLDKEY,
    ])
  })
})

describe("borrowed gamma", () => {
  const borrowed = (balance: bigint, spendable = balance, dailySpendCap: bigint | null = null) => ({
    netuid: 51,
    hotkey: BORROWER_A,
    coldkey: LENDER,
    balance,
    spendable,
    dailySpendCap,
  })

  it("is a balance of its own when the account funds nothing on the subnet, with a zero total", () => {
    const json = toGammaBalance(BORROWER_A, SN51, [], new Map(), borrowed(198130878n))
    if (!json) throw new Error("expected a balance")
    const balance = new Balance(json)

    expect(json.values).toEqual([
      {
        type: "extra",
        label: `gamma-borrowed:${LENDER}`,
        amount: "198130878",
        meta: {
          type: "gamma-borrowed",
          lender: LENDER,
          spendable: "198130878",
          dailySpendCap: null,
        },
      },
    ])
    expect(getGammaDeposits(json)).toEqual([])
    expect(getGammaBorrowed(json)).toEqual({
      lender: LENDER,
      balance: 198130878n,
      spendable: 198130878n,
      dailySpendCap: null,
      status: "open",
    })
    expect({
      total: balance.total.planck,
      rawTotal: getRawTotalPlanck(json),
      free: balance.free.planck,
      reserved: balance.reserved.planck,
      locked: balance.locked.planck,
      transferable: balance.transferable.planck,
      unavailable: balance.unavailable.planck,
    }).toEqual({
      total: 0n,
      rawTotal: 0n,
      free: 0n,
      reserved: 0n,
      locked: 0n,
      transferable: 0n,
      unavailable: 0n,
    })
  })

  it("sits beside the account's own deposit without changing its total", () => {
    const json = toGammaBalance(
      BORROWER_A,
      SN51,
      [{ ...lenderDeposit(HOTKEY_C, 5n), coldkey: BORROWER_A }],
      new Map(),
      borrowed(200n, 50n, 50n)
    )
    if (!json) throw new Error("expected a balance")
    const balance = new Balance(json)

    expect(getGammaDeposits(json).map(({ hotkey, balance }) => [hotkey, balance])).toEqual([
      [HOTKEY_C, 5n],
    ])
    expect(getGammaBorrowed(json)).toEqual({
      lender: LENDER,
      balance: 200n,
      spendable: 50n,
      dailySpendCap: 50n,
      status: "capped",
    })
    expect([balance.total.planck, balance.reserved.planck, getRawTotalPlanck(json)]).toEqual([
      5n,
      5n,
      5n,
    ])
  })

  it("makes no balance from an empty borrowed deposit", () => {
    expect(toGammaBalance(BORROWER_A, SN51, [], new Map(), borrowed(0n))).toBeNull()
  })
})
