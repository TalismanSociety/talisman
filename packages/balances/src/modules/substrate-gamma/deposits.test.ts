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
  { spendable = balance, dailySpendCap = null as bigint | null } = {}
): GammaDeposit => ({ hotkey, coldkey: COLDKEY, balance, spendable, dailySpendCap })

describe("gamma deposits", () => {
  it("round-trips open, capped and paused deposits", () => {
    const deposits = [
      funded(HOTKEY_A, 300n),
      funded(HOTKEY_B, 200n, { spendable: 50n, dailySpendCap: 50n }),
      funded(HOTKEY_C, 100n, { spendable: 0n, dailySpendCap: 0n }),
    ]

    const json = toGammaBalance({
      address: COLDKEY,
      tokenId: subGammaTokenId("bittensor", 25),
      funded: deposits,
      owners: null,
      borrowed: null,
    })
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
      free: 600n,
      transferable: 600n,
    })
  })

  it("keeps only the funded deposits of a subnet", () => {
    const json = toGammaBalance({
      address: COLDKEY,
      tokenId: subGammaTokenId("bittensor", 51),
      funded: [funded(HOTKEY_A, 0n), funded(HOTKEY_B, 5n)],
      owners: null,
      borrowed: null,
    })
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
    const json = toGammaBalance({
      address: COLDKEY,
      tokenId: subGammaTokenId("bittensor", 80),
      funded: [funded(HOTKEY_A, 10n), funded(HOTKEY_B, 20n)],
      owners: null,
      borrowed: null,
    })

    expect(json?.values.map(getValueId)).toEqual([
      "gamma-deposit:5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns::free::::",
      "gamma-deposit:5CiVZ2VFrM7N6dmkCbnhrq6jaCp75jxMADAqPo1hv5oizGnt::free::::",
    ])
  })
})

// the operator's finney deposits on subnet 51: all three keys are linked to no coldkey
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const BORROWER_A = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const BORROWER_B = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"
const SN51 = subGammaTokenId("bittensor", 51)
const lenderDeposit = (hotkey: string, balance: bigint): GammaDeposit => ({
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
  it("makes the lender's own key a free value and its unlinked borrowers' keys reserved ones", () => {
    const json = toGammaBalance({
      address: LENDER,
      tokenId: SN51,
      funded: LENDER_DEPOSITS,
      owners: new Map(),
      borrowed: null,
    })
    if (!json) throw new Error("expected a balance")

    expect(json.values.map(({ type, amount }) => [type, amount])).toEqual([
      ["free", "204530599"],
      ["reserved", "198130878"],
      ["reserved", "198302656"],
    ])
    expect(
      getGammaDeposits(json).map(({ hotkey, balance, ownership }) => [hotkey, balance, ownership])
    ).toEqual([
      [LENDER, 204530599n, "balance"],
      [BORROWER_A, 198130878n, "lent"],
      [BORROWER_B, 198302656n, "lent"],
    ])
    const balance = new Balance(json)
    expect({
      total: balance.total.planck,
      rawTotal: getRawTotalPlanck(json),
      transferable: balance.transferable.planck,
      unavailable: balance.unavailable.planck,
    }).toEqual({
      total: 600964133n,
      rawTotal: 600964133n,
      transferable: 204530599n,
      unavailable: 396433534n,
    })
  })

  it.each([
    ["the account itself", HOTKEY_A, HOTKEY_A, OTHER_COLDKEY, "free", "balance"],
    [
      "the account in another encoding",
      HOTKEY_A,
      HOTKEY_A_PREFIX_0,
      OTHER_COLDKEY,
      "free",
      "balance",
    ],
    ["linked to the account", HOTKEY_A, COLDKEY, COLDKEY, "free", "balance"],
    [
      "linked to the account in another encoding",
      HOTKEY_A,
      COLDKEY,
      COLDKEY_PREFIX_0,
      "free",
      "balance",
    ],
    ["linked to another coldkey", HOTKEY_A, COLDKEY, OTHER_COLDKEY, "reserved", "lent"],
    ["linked to no coldkey", HOTKEY_A, COLDKEY, null, "reserved", "lent"],
  ] as const)(
    "classifies a deposit whose key is %s",
    (_, hotkey, account, hotkeyOwner, type, ownership) => {
      const json = toGammaBalance({
        address: account,
        tokenId: subGammaTokenId("bittensor", 117),
        funded: [{ ...funded(hotkey, 10n), coldkey: account }],
        owners: new Map(hotkeyOwner ? [[hotkey, hotkeyOwner]] : []),
        borrowed: null,
      })
      if (!json) throw new Error("expected a balance")

      expect(json.values.map((value) => value.type)).toEqual([type])
      expect(getGammaDeposits(json).map((deposit) => deposit.ownership)).toEqual([ownership])
    }
  )

  it("makes every deposit a free value when the owner read did not happen", () => {
    const json = toGammaBalance({
      address: LENDER,
      tokenId: SN51,
      funded: LENDER_DEPOSITS,
      owners: null,
      borrowed: null,
    })
    if (!json) throw new Error("expected a balance")

    expect(json.values.map(({ type }) => type)).toEqual(["free", "free", "free"])
    expect(getGammaDeposits(json).map((deposit) => deposit.ownership)).toEqual([
      "balance",
      "balance",
      "balance",
    ])
  })
})

describe("borrowed gamma", () => {
  const borrowed = (balance: bigint, spendable = balance, dailySpendCap: bigint | null = null) => ({
    hotkey: BORROWER_A,
    coldkey: LENDER,
    balance,
    spendable,
    dailySpendCap,
  })

  it("is a balance of its own when the account funds nothing on the subnet, with a zero total", () => {
    const json = toGammaBalance({
      address: BORROWER_A,
      tokenId: SN51,
      funded: [],
      owners: new Map(),
      borrowed: borrowed(198130878n),
    })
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
    const json = toGammaBalance({
      address: BORROWER_A,
      tokenId: SN51,
      funded: [{ ...lenderDeposit(HOTKEY_C, 5n), coldkey: BORROWER_A }],
      owners: new Map(),
      borrowed: borrowed(200n, 50n, 50n),
    })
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
    expect(
      toGammaBalance({
        address: BORROWER_A,
        tokenId: SN51,
        funded: [],
        owners: new Map(),
        borrowed: borrowed(0n),
      })
    ).toBeNull()
  })
})
