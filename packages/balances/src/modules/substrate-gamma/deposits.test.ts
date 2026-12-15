import { subGammaTokenId } from "@talismn/chaindata-provider"
import { describe, expect, it } from "vitest"

import { Balance } from "../../classes/Balance"
import { getRawTotalPlanck } from "../../classes/rawBalance"
import { getValueId } from "../../types"
import type { GammaDeposit } from "./chain"
import { getGammaPositions, toGammaBalance } from "./deposits"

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

    const positions = getGammaPositions(json)
    expect(positions.deposits).toEqual([
      {
        hotkey: HOTKEY_A,
        balance: 300n,
        spendable: 300n,
        dailySpendCap: null,
        status: "open",
        ownership: "unknown",
      },
      {
        hotkey: HOTKEY_B,
        balance: 200n,
        spendable: 50n,
        dailySpendCap: 50n,
        status: "capped",
        ownership: "unknown",
      },
      {
        hotkey: HOTKEY_C,
        balance: 100n,
        spendable: 0n,
        dailySpendCap: 0n,
        status: "paused",
        ownership: "unknown",
      },
    ])
    expect(positions.borrowed).toBeNull()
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
    const json = toGammaBalance({
      address: COLDKEY,
      tokenId: subGammaTokenId("bittensor", 51),
      funded: [funded(HOTKEY_A, 0n), funded(HOTKEY_B, 5n)],
      owners: null,
      borrowed: null,
    })
    if (!json) throw new Error("expected a balance")

    expect(getGammaPositions(json).deposits).toEqual([
      {
        hotkey: HOTKEY_B,
        balance: 5n,
        spendable: 5n,
        dailySpendCap: null,
        status: "open",
        ownership: "unknown",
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
  it("reserves deposits on both the lender's own key and its borrowers' unlinked keys", () => {
    const json = toGammaBalance({
      address: LENDER,
      tokenId: SN51,
      funded: LENDER_DEPOSITS,
      owners: new Map(),
      borrowed: null,
    })
    if (!json) throw new Error("expected a balance")

    expect(json.values.map(({ type, amount }) => [type, amount])).toEqual([
      ["reserved", "204530599"],
      ["reserved", "198130878"],
      ["reserved", "198302656"],
    ])
    expect(
      getGammaPositions(json).deposits.map(({ hotkey, balance, ownership }) => [
        hotkey,
        balance,
        ownership,
      ])
    ).toEqual([
      [LENDER, 204530599n, "own"],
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
      transferable: 0n,
      unavailable: 600964133n,
    })
  })

  it("keeps a paused own deposit separate from held gamma", () => {
    const json = toGammaBalance({
      address: COLDKEY,
      tokenId: SN51,
      held: 100000000n,
      funded: [funded(COLDKEY, 183365166n, { spendable: 0n, dailySpendCap: 0n })],
      owners: null,
      borrowed: null,
    })
    if (!json) throw new Error("expected a balance")
    const balance = new Balance(json)

    expect(getGammaPositions(balance.toJSON())).toEqual({
      held: 100000000n,
      deposits: [
        {
          hotkey: COLDKEY,
          balance: 183365166n,
          spendable: 0n,
          dailySpendCap: 0n,
          status: "paused",
          ownership: "own",
        },
      ],
      borrowed: null,
    })
    expect(balance.total.planck).toBe(283365166n)
    expect(balance.free.planck).toBe(100000000n)
    expect(balance.transferable.planck).toBe(100000000n)
    expect(balance.reserved.planck).toBe(183365166n)
  })

  it.each([
    ["the account itself", HOTKEY_A, HOTKEY_A, OTHER_COLDKEY, "own"],
    ["the account in another encoding", HOTKEY_A, HOTKEY_A_PREFIX_0, OTHER_COLDKEY, "own"],
    ["linked to the account", HOTKEY_A, COLDKEY, COLDKEY, "own"],
    ["linked to the account in another encoding", HOTKEY_A, COLDKEY, COLDKEY_PREFIX_0, "own"],
    ["linked to another coldkey", HOTKEY_A, COLDKEY, OTHER_COLDKEY, "lent"],
    ["linked to no coldkey", HOTKEY_A, COLDKEY, null, "lent"],
  ] as const)(
    "classifies a deposit whose key is %s",
    (_, hotkey, account, hotkeyOwner, ownership) => {
      const json = toGammaBalance({
        address: account,
        tokenId: subGammaTokenId("bittensor", 117),
        funded: [{ ...funded(hotkey, 10n), coldkey: account }],
        owners: new Map([[hotkey, hotkeyOwner]]),
        borrowed: null,
      })
      if (!json) throw new Error("expected a balance")

      expect(json.values).toMatchObject([{ type: "reserved", meta: { ownership } }])
      expect(getGammaPositions(json).deposits.map((deposit) => deposit.ownership)).toEqual([
        ownership,
      ])
    }
  )

  it("marks only other keys as unknown when the owner read is unavailable", () => {
    const json = toGammaBalance({
      address: LENDER,
      tokenId: SN51,
      funded: LENDER_DEPOSITS,
      owners: null,
      borrowed: null,
    })
    if (!json) throw new Error("expected a balance")

    expect(json.values.map(({ type }) => type)).toEqual(["reserved", "reserved", "reserved"])
    expect(getGammaPositions(json).deposits.map((deposit) => deposit.ownership)).toEqual([
      "own",
      "unknown",
      "unknown",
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
    expect(getGammaPositions(json)).toEqual({
      held: 0n,
      deposits: [],
      borrowed: {
        lender: LENDER,
        balance: 198130878n,
        spendable: 198130878n,
        dailySpendCap: null,
        status: "open",
      },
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

  it("sits beside held gamma and a funded deposit without changing the total", () => {
    const json = toGammaBalance({
      address: BORROWER_A,
      tokenId: SN51,
      funded: [{ ...lenderDeposit(HOTKEY_C, 5n), coldkey: BORROWER_A }],
      owners: new Map(),
      borrowed: borrowed(200n, 50n, 50n),
      held: 10n,
    })
    if (!json) throw new Error("expected a balance")
    const balance = new Balance(json)

    const positions = getGammaPositions(json)
    expect(positions.held).toBe(10n)
    expect(positions.deposits.map(({ hotkey, balance }) => [hotkey, balance])).toEqual([
      [HOTKEY_C, 5n],
    ])
    expect(positions.borrowed).toEqual({
      lender: LENDER,
      balance: 200n,
      spendable: 50n,
      dailySpendCap: 50n,
      status: "capped",
    })
    expect([balance.total.planck, balance.reserved.planck, getRawTotalPlanck(json)]).toEqual([
      15n,
      5n,
      15n,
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
