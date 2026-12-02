import { describe, expect, it } from "vitest"

import type { BalanceDef } from "../shared/types"
import type { GammaDeposit } from "./chain"
import type { MODULE_TYPE } from "./config"
import { getGammaBorrowed, getGammaDeposits } from "./deposits"
import {
  failGammaPlan,
  type GammaPlan,
  type GammaReads,
  mergeGammaReads,
  NO_GAMMA_READS,
  planGammaReads,
  toGammaResults,
} from "./reads"
import type { GammaPair, GammaStorage, StoredGammaDeposit } from "./storage"

// the operator's finney accounts on subnet 51
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const BORROWER = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const IDLE = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"
/** a funded key that is not an account of the request */
const API_KEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"

const PAIRS: GammaPair[] = [LENDER, BORROWER, IDLE].map((account) => ({ netuid: 51, account }))

const stored = (coldkey: string, balance: bigint, raw: `0x${string}`): StoredGammaDeposit => ({
  raw,
  coldkey,
  balance,
})

const storageOf = (
  fundedKeys: Record<string, string[]> | null,
  deposits: Record<string, StoredGammaDeposit>
): GammaStorage => ({
  fundedKeys: fundedKeys && new Map(Object.entries(fundedKeys)),
  deposits: new Map(Object.entries(deposits)),
  owners: new Map(),
})

const NOTHING = storageOf({}, {})

/** the lender funds its own address and the borrower's, which the borrower spends */
const LENT = storageOf(
  { [`51:${LENDER}`]: [LENDER, BORROWER] },
  {
    [`51:${LENDER}`]: stored(LENDER, 204530599n, "0x01"),
    [`51:${BORROWER}`]: stored(LENDER, 198130878n, "0x02"),
  }
)

const deposit = (
  hotkey: string,
  coldkey: string,
  balance: bigint,
  dailySpendCap: bigint | null = null
): GammaDeposit => ({ netuid: 51, hotkey, coldkey, balance, spendable: balance, dailySpendCap })

const LENDER_DEPOSITS = [deposit(LENDER, LENDER, 204530599n), deposit(BORROWER, LENDER, 198130878n)]
const BORROWED = deposit(BORROWER, LENDER, 198130878n)

const calls = ({ funded, borrowed }: GammaPlan) => ({
  funded: funded.map(({ account }) => account),
  borrowed: borrowed.map(({ netuid, account }) => [netuid, account]),
})

/** the reads after every planned call answers */
const answered = (
  reads: GammaReads,
  plan: GammaPlan,
  funded: Record<string, GammaDeposit[] | Error>,
  borrowed: Record<string, GammaDeposit | null | Error>
): GammaReads =>
  mergeGammaReads(mergeGammaReads(reads, plan.settled), {
    funded: new Map(
      plan.funded.map(({ account, seen }) => [account, { seen, value: funded[account] }])
    ),
    borrowed: new Map(
      plan.borrowed.map(({ netuid, account, seen }) => [
        `${netuid}:${account}`,
        { seen, value: borrowed[`${netuid}:${account}`] },
      ])
    ),
  })

const readLent = (storage = LENT) =>
  answered(
    NO_GAMMA_READS,
    planGammaReads(PAIRS, storage, NO_GAMMA_READS, false),
    { [LENDER]: LENDER_DEPOSITS },
    { [`51:${BORROWER}`]: BORROWED }
  )

describe("planGammaReads", () => {
  it("plans no call when storage holds nothing, and settles every account as empty", () => {
    const plan = planGammaReads(PAIRS, NOTHING, NO_GAMMA_READS, false)

    expect(calls(plan)).toEqual({ funded: [], borrowed: [] })
    expect([...plan.settled.funded].map(([account, { value }]) => [account, value])).toEqual([
      [LENDER, []],
      [BORROWER, []],
      [IDLE, []],
    ])
    expect([...plan.settled.borrowed].map(([slot, { value }]) => [slot, value])).toEqual([
      [`51:${LENDER}`, null],
      [`51:${BORROWER}`, null],
      [`51:${IDLE}`, null],
    ])
  })

  it("plans one funded call for the account whose index lists keys, and one borrowed call for the slot another coldkey funded", () => {
    expect(calls(planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false))).toEqual({
      funded: [LENDER],
      borrowed: [[51, BORROWER]],
    })
  })

  it("does not take the account's own deposit for borrowed", () => {
    const own = storageOf(
      { [`51:${LENDER}`]: [LENDER] },
      { [`51:${LENDER}`]: stored(LENDER, 204530599n, "0x01") }
    )

    expect(calls(planGammaReads(PAIRS, own, NO_GAMMA_READS, false))).toEqual({
      funded: [LENDER],
      borrowed: [],
    })
  })

  it("plans no call for a borrowed deposit that is empty", () => {
    const empty = storageOf({}, { [`51:${BORROWER}`]: stored(LENDER, 0n, "0x02") })

    expect(calls(planGammaReads(PAIRS, empty, NO_GAMMA_READS, false))).toEqual({
      funded: [],
      borrowed: [],
    })
  })

  it("plans nothing for storage it has read, with or without a refresh", () => {
    const reads = readLent()

    for (const refresh of [false, true])
      expect(planGammaReads(PAIRS, LENT, reads, refresh)).toEqual({
        settled: NO_GAMMA_READS,
        funded: [],
        borrowed: [],
      })
  })

  it("plans the funder's call only when a deposit on a key it funds changes", () => {
    const lentKey = storageOf(
      { [`51:${LENDER}`]: [LENDER, API_KEY] },
      {
        [`51:${LENDER}`]: stored(LENDER, 204530599n, "0x01"),
        [`51:${API_KEY}`]: stored(LENDER, 198130878n, "0x02"),
      }
    )
    const toppedUp = storageOf(
      { [`51:${LENDER}`]: [LENDER, API_KEY] },
      {
        [`51:${LENDER}`]: stored(LENDER, 204530599n, "0x01"),
        [`51:${API_KEY}`]: stored(LENDER, 298130878n, "0x03"),
      }
    )
    const reads = readLent(lentKey)

    expect(calls(planGammaReads(PAIRS, toppedUp, reads, false))).toEqual({
      funded: [LENDER],
      borrowed: [],
    })
  })

  it("plans the borrower's call only when the borrowed deposit changes, and the lender's because it funds it", () => {
    const spent = storageOf(
      { [`51:${LENDER}`]: [LENDER, BORROWER] },
      {
        [`51:${LENDER}`]: stored(LENDER, 204530599n, "0x01"),
        [`51:${BORROWER}`]: stored(LENDER, 100000000n, "0x04"),
      }
    )

    expect(calls(planGammaReads(PAIRS, spent, readLent(), false))).toEqual({
      funded: [LENDER],
      borrowed: [[51, BORROWER]],
    })
  })

  it("plans a funded call when the index lists a new key, and settles a slot the lender took back", () => {
    const moved = storageOf(
      { [`51:${LENDER}`]: [LENDER, API_KEY] },
      {
        [`51:${LENDER}`]: stored(LENDER, 204530599n, "0x01"),
        [`51:${API_KEY}`]: stored(LENDER, 198130878n, "0x02"),
      }
    )
    const plan = planGammaReads(PAIRS, moved, readLent(), false)

    expect(calls(plan)).toEqual({ funded: [LENDER], borrowed: [] })
    expect([...plan.settled.borrowed].map(([slot, { value }]) => [slot, value])).toEqual([
      [`51:${BORROWER}`, null],
    ])
  })

  it("plans a failed read again on a refresh only", () => {
    const rpcDown = new Error("rpc down")
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false),
      { [LENDER]: rpcDown },
      { [`51:${BORROWER}`]: rpcDown }
    )

    expect(calls(planGammaReads(PAIRS, LENT, reads, false))).toEqual({ funded: [], borrowed: [] })
    expect(calls(planGammaReads(PAIRS, LENT, reads, true))).toEqual({
      funded: [LENDER],
      borrowed: [[51, BORROWER]],
    })
  })

  it("plans every planned call as failed with failGammaPlan, so a refresh plans them again", () => {
    const plan = planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false)
    const reads = mergeGammaReads(plan.settled, failGammaPlan(plan, new Error("rpc down")))

    expect(calls(planGammaReads(PAIRS, LENT, reads, false))).toEqual({ funded: [], borrowed: [] })
    expect(calls(planGammaReads(PAIRS, LENT, reads, true))).toEqual({
      funded: [LENDER],
      borrowed: [[51, BORROWER]],
    })
  })

  it("plans a capped deposit again on a refresh only, funded or borrowed", () => {
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false),
      {
        [LENDER]: [
          deposit(LENDER, LENDER, 204530599n),
          deposit(BORROWER, LENDER, 198130878n, 5000000000n),
        ],
      },
      { [`51:${BORROWER}`]: deposit(BORROWER, LENDER, 198130878n, 5000000000n) }
    )

    expect(calls(planGammaReads(PAIRS, LENT, reads, false))).toEqual({ funded: [], borrowed: [] })
    expect(calls(planGammaReads(PAIRS, LENT, reads, true))).toEqual({
      funded: [LENDER],
      borrowed: [[51, BORROWER]],
    })
  })

  it("does not plan a paused deposit again on a refresh, funded or borrowed", () => {
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false),
      {
        [LENDER]: [deposit(LENDER, LENDER, 204530599n), deposit(BORROWER, LENDER, 198130878n, 0n)],
      },
      { [`51:${BORROWER}`]: deposit(BORROWER, LENDER, 198130878n, 0n) }
    )

    expect(calls(planGammaReads(PAIRS, LENT, reads, true))).toEqual({ funded: [], borrowed: [] })
  })

  it("without the funder index, plans every account's funded call at first and on each refresh", () => {
    const unindexed = storageOf(null, { [`51:${BORROWER}`]: stored(LENDER, 198130878n, "0x02") })
    const first = planGammaReads(PAIRS, unindexed, NO_GAMMA_READS, false)
    const reads = answered(
      NO_GAMMA_READS,
      first,
      { [LENDER]: LENDER_DEPOSITS, [BORROWER]: [], [IDLE]: [] },
      { [`51:${BORROWER}`]: BORROWED }
    )

    expect(calls(first)).toEqual({ funded: [LENDER, BORROWER, IDLE], borrowed: [[51, BORROWER]] })
    expect(calls(planGammaReads(PAIRS, unindexed, reads, false))).toEqual({
      funded: [],
      borrowed: [],
    })
    expect(calls(planGammaReads(PAIRS, unindexed, reads, true))).toEqual({
      funded: [LENDER, BORROWER, IDLE],
      borrowed: [],
    })
  })
})

const gammaToken = (netuid: number) =>
  ({
    id: `bittensor:substrate-gamma:${netuid}`,
    type: "substrate-gamma",
    platform: "polkadot",
    networkId: "bittensor",
    netuid,
  }) as BalanceDef<typeof MODULE_TYPE>["token"]

const DEFS = [LENDER, BORROWER, IDLE].map((address) => ({ token: gammaToken(51), address }))

const view = (results: ReturnType<typeof toGammaResults>) => ({
  balances: results.success.map((balance) => [
    balance.address,
    getGammaDeposits(balance).map(({ hotkey, balance, ownership }) => [hotkey, balance, ownership]),
    getGammaBorrowed(balance)?.balance ?? null,
  ]),
  errors: results.errors.map(({ tokenId, address, error }) => [tokenId, address, error.message]),
  dynamicTokens: results.dynamicTokens?.map(({ id }) => id),
})

describe("toGammaResults", () => {
  it("emits the lender's deposits with their ownership and the borrower's borrowed-only balance", () => {
    const owners = new Map([
      [LENDER, null],
      [BORROWER, null],
    ])

    expect(view(toGammaResults("bittensor", DEFS, readLent(), owners))).toEqual({
      balances: [
        [
          LENDER,
          [
            [LENDER, 204530599n, "balance"],
            [BORROWER, 198130878n, "lent"],
          ],
          null,
        ],
        [BORROWER, [], 198130878n],
      ],
      errors: [],
      dynamicTokens: [],
    })
  })

  it("shows every deposit of a balance as balance while the owner of one of its keys is not read", () => {
    const owners = new Map([[LENDER, null]])

    expect(view(toGammaResults("bittensor", DEFS, readLent(), owners)).balances[0]).toEqual([
      LENDER,
      [
        [LENDER, 204530599n, "balance"],
        [BORROWER, 198130878n, "balance"],
      ],
      null,
    ])
  })

  it("keeps the lent label when only the owner of an emptied deposit's key is not read", () => {
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false),
      { [LENDER]: [...LENDER_DEPOSITS, deposit(API_KEY, LENDER, 0n)] },
      { [`51:${BORROWER}`]: BORROWED }
    )
    const owners = new Map([
      [LENDER, null],
      [BORROWER, null],
    ])

    expect(view(toGammaResults("bittensor", DEFS, reads, owners)).balances[0]).toEqual([
      LENDER,
      [
        [LENDER, 204530599n, "balance"],
        [BORROWER, 198130878n, "lent"],
      ],
      null,
    ])
  })

  it("reports each pair of an account whose funded read failed, and keeps the others", () => {
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false),
      { [LENDER]: new Error("rpc down") },
      { [`51:${BORROWER}`]: BORROWED }
    )

    expect(view(toGammaResults("bittensor", DEFS, reads, null))).toEqual({
      balances: [[BORROWER, [], 198130878n]],
      errors: [["bittensor:substrate-gamma:51", LENDER, "rpc down"]],
      dynamicTokens: [],
    })
  })

  it("reports a borrowed-only pair whose borrowed read failed, and keeps a funded balance without it", () => {
    const lendsBack = storageOf(
      { [`51:${LENDER}`]: [BORROWER], [`51:${BORROWER}`]: [LENDER] },
      {
        [`51:${LENDER}`]: stored(BORROWER, 5n, "0x05"),
        [`51:${BORROWER}`]: stored(LENDER, 198130878n, "0x02"),
      }
    )
    const rpcDown = new Error("rpc down")
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, lendsBack, NO_GAMMA_READS, false),
      { [LENDER]: [deposit(BORROWER, LENDER, 198130878n)], [BORROWER]: [] },
      { [`51:${LENDER}`]: rpcDown, [`51:${BORROWER}`]: rpcDown }
    )

    expect(view(toGammaResults("bittensor", DEFS, reads, null))).toEqual({
      balances: [[LENDER, [[BORROWER, 198130878n, "balance"]], null]],
      errors: [
        [
          "bittensor:substrate-gamma:51",
          BORROWER,
          "Failed to read borrowed substrate-gamma on bittensor",
        ],
      ],
      dynamicTokens: [],
    })
  })

  it("reports a token for a funded deposit on a subnet nobody requested", () => {
    const reads = answered(
      NO_GAMMA_READS,
      planGammaReads(PAIRS, LENT, NO_GAMMA_READS, false),
      { [LENDER]: [...LENDER_DEPOSITS, { ...deposit(API_KEY, LENDER, 7n), netuid: 53 }] },
      { [`51:${BORROWER}`]: BORROWED }
    )

    expect(view(toGammaResults("bittensor", DEFS, reads, null)).dynamicTokens).toEqual([
      "bittensor:substrate-gamma:53",
    ])
  })
})
