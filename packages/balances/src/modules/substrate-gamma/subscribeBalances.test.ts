import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import log from "../../log"
import type { FetchBalanceResults, TokensWithAddresses } from "../../types/IBalanceModule"
import { fixtureHex } from "./__fixtures__"
import {
  type ChainDeposit,
  fakeGammaChain,
  fifteenGammaAccounts,
  gammaMetadataWith,
} from "./__fixtures__/fakeGammaChain"
import { getGammaBorrowed, getGammaDeposits } from "./deposits"
import { getMiniMetadata } from "./getMiniMetadata"
import { subscribeBalances } from "./subscribeBalances"

vi.mock("../../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const miniMetadata = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 497,
  metadataRpc: fixtureHex("metadata-497.scale.gz"),
})

const { accounts, funders, borrowers, apiKey, newKey, deposits } = fifteenGammaAccounts()
const [f0, f1, f2, f3, f4] = funders
const [b0, b1] = borrowers

const subscribe = (
  chain: ReturnType<typeof fakeGammaChain>,
  { networkId = "bittensor", metadata = miniMetadata } = {}
) => {
  const emits: FetchBalanceResults[] = []
  const subscription = subscribeBalances({
    networkId,
    tokensWithAddresses: [
      [
        {
          id: `${networkId}:substrate-gamma:51`,
          type: "substrate-gamma",
          platform: "polkadot",
          networkId,
          netuid: 51,
        } as TokensWithAddresses[number][0],
        accounts,
      ],
    ],
    connector: chain.connector,
    miniMetadata: { ...metadata, chainId: networkId },
  }).subscribe((results) => emits.push(results))
  return { emits, subscription }
}

const view = ({ success, errors }: FetchBalanceResults) => ({
  balances: success.map((balance) => [
    balance.address,
    getGammaDeposits(balance).map(({ hotkey, balance, ownership }) => [hotkey, balance, ownership]),
    getGammaBorrowed(balance)?.balance ?? null,
  ]),
  errors: errors.map(({ address, error }) => [address, error.message]),
})

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}
const tick = async () => {
  await vi.advanceTimersByTimeAsync(30_000)
  await settle()
}

const withDeposit = (changed: ChainDeposit) =>
  deposits.map((deposit) => (deposit.hotkey === changed.hotkey ? changed : deposit))
const depositOn = (hotkey: string) => {
  const deposit = deposits.find((d) => d.hotkey === hotkey)
  if (!deposit) throw new Error(`no deposit on ${hotkey}`)
  return deposit
}

const PIN = [["chain_getBlockHash"], ["state_getRuntimeVersion"]]
const stage1 = (addresses: string[]) => [
  ...addresses.map((address) => `funded keys 51 ${address}`),
  ...addresses.map((address) => `deposit 51 ${address}`),
]
const owners = (...keys: string[]) => keys.map((key) => `owner ${key}`)
const STAGE_2 = [`deposit 51 ${apiKey}`, ...owners(f0, b0, f1, apiKey, f2, f3, f4)]

const BALANCES = [
  [
    f0,
    [
      [f0, 5n, "balance"],
      [b0, 7n, "lent"],
    ],
    null,
  ],
  [
    f1,
    [
      [f1, 5n, "balance"],
      [apiKey, 9n, "lent"],
    ],
    null,
  ],
  [f2, [[f2, 5n, "balance"]], null],
  [f3, [[f3, 5n, "balance"]], null],
  [f4, [[f4, 5n, "balance"]], null],
  [b0, [], 7n],
  [b1, [], 7n],
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] })
  vi.mocked(log.warn).mockClear()
})
afterEach(() => vi.useRealTimers())

describe("substrate-gamma subscribeBalances", () => {
  it("runs 5 funded calls and 2 borrowed calls on the first snapshot of 15 accounts, and sends nothing on a timer tick", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()

    expect(emits.map(view)).toEqual([{ balances: BALANCES, errors: [] }])
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_subscribeStorage", ...stage1(accounts)],
      ["state_subscribeStorage", ...STAGE_2],
      ...PIN,
      ["state_queryStorageAt", ...stage1([...funders, ...borrowers])],
      ["state_queryStorageAt", ...STAGE_2],
      ...funders.map((funder) => ["get_gamma_deposits_for_coldkey", funder]),
      ["get_gamma_deposit", 51, b0],
      ["get_gamma_deposit", 51, b1],
    ])

    await tick()
    await tick()
    expect(chain.takeRequests()).toEqual([])
    expect(emits).toHaveLength(1)

    subscription.unsubscribe()
    await tick()
    expect(chain.takeRequests()).toEqual([
      ["state_unsubscribeStorage"],
      ["state_unsubscribeStorage"],
    ])
  })

  it("keeps at most 4 runtime calls in flight when 12 accounts fund gamma on the first snapshot, and reads all 12", async () => {
    const twelve = accounts.slice(0, 12)
    const chain = fakeGammaChain({
      deposits: twelve.map((account) => ({
        netuid: 51,
        hotkey: account,
        coldkey: account,
        balance: 5n,
      })),
    })
    const { emits, subscription } = subscribe(chain)
    await settle()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_subscribeStorage", ...stage1(accounts)],
      ["state_subscribeStorage", ...owners(...twelve)],
      ...PIN,
      ["state_queryStorageAt", ...stage1(twelve)],
      ["state_queryStorageAt", ...owners(...twelve)],
      ...twelve.map((account) => ["get_gamma_deposits_for_coldkey", account]),
    ])
    expect(chain.peakCallsInFlight()).toBe(4)
    expect(emits.map(view)).toEqual([
      {
        balances: twelve.map((account) => [account, [[account, 5n, "balance"]], null]),
        errors: [],
      },
    ])
    subscription.unsubscribe()
  })

  it("sends nothing but the two subscriptions' requests for accounts without gamma", async () => {
    const chain = fakeGammaChain()
    const { emits, subscription } = subscribe(chain)
    await settle()
    await tick()

    expect(emits.map(view)).toEqual([{ balances: [], errors: [] }])
    expect(chain.takeRequests()).toEqual([...PIN, ["state_subscribeStorage", ...stage1(accounts)]])
    subscription.unsubscribe()
  })

  it("runs exactly one call when a borrower spends gamma that a lender outside the request funds", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: withDeposit({ ...depositOn(b1), balance: 6n }) })
    await settle()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([b1])],
      ["get_gamma_deposit", 51, b1],
    ])
    expect(emits.map(view).at(-1)?.balances.at(-1)).toEqual([b1, [], 6n])
    expect(emits).toHaveLength(2)
    subscription.unsubscribe()
  })

  it("runs the borrower's call and its lender's call when both are in the request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: withDeposit({ ...depositOn(b0), balance: 6n }) })
    await settle()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([f0, b0])],
      ["state_queryStorageAt", ...owners(f0, b0)],
      ["get_gamma_deposits_for_coldkey", f0],
      ["get_gamma_deposit", 51, b0],
    ])
    expect(emits.map(view).at(-1)?.balances).toEqual([
      [
        f0,
        [
          [f0, 5n, "balance"],
          [b0, 6n, "lent"],
        ],
        null,
      ],
      ...BALANCES.slice(1, 5),
      [b0, [], 6n],
      BALANCES[6],
    ])
    subscription.unsubscribe()
  })

  it("runs exactly one funded call when a lender tops up a deposit on a key outside the request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: withDeposit({ ...depositOn(apiKey), balance: 12n }) })
    await settle()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([f1])],
      ["state_queryStorageAt", `deposit 51 ${apiKey}`, ...owners(f1, apiKey)],
      ["get_gamma_deposits_for_coldkey", f1],
    ])
    expect(emits.map(view).at(-1)?.balances[1]).toEqual([
      f1,
      [
        [f1, 5n, "balance"],
        [apiKey, 12n, "lent"],
      ],
      null,
    ])
    subscription.unsubscribe()
  })

  it("subscribes to the new key and runs one funded call when a funder opens a deposit", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({
      deposits: [...deposits, { netuid: 51, hotkey: newKey, coldkey: f2, balance: 3n }],
    })
    await settle()

    expect(chain.takeRequests()).toEqual([
      [
        "state_subscribeStorage",
        `deposit 51 ${apiKey}`,
        `deposit 51 ${newKey}`,
        ...owners(f0, b0, f1, apiKey, f2, newKey, f3, f4),
      ],
      ["state_unsubscribeStorage"],
      ...PIN,
      ["state_queryStorageAt", ...stage1([f2])],
      ["state_queryStorageAt", `deposit 51 ${newKey}`, ...owners(f2, newKey)],
      ["get_gamma_deposits_for_coldkey", f2],
    ])
    expect(emits.map(view).at(-1)?.balances[2]).toEqual([
      f2,
      [
        [f2, 5n, "balance"],
        [newKey, 3n, "lent"],
      ],
      null,
    ])
    expect(emits).toHaveLength(2)
    subscription.unsubscribe()
  })

  it("unsubscribes from the closed key and runs one funded call when a funder closes a deposit", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: deposits.filter(({ hotkey }) => hotkey !== apiKey) })
    await settle()

    expect(chain.takeRequests()).toEqual([
      ["state_subscribeStorage", ...owners(f0, b0, f1, f2, f3, f4)],
      ["state_unsubscribeStorage"],
      ...PIN,
      ["state_queryStorageAt", ...stage1([f1])],
      ["state_queryStorageAt", ...owners(f1)],
      ["get_gamma_deposits_for_coldkey", f1],
    ])
    expect(emits.map(view).at(-1)?.balances[1]).toEqual([f1, [[f1, 5n, "balance"]], null])
    expect(emits).toHaveLength(2)
    subscription.unsubscribe()
  })

  it("keeps the watched lent labels and warns when a read's second storage request fails, and reads again on the next tick", async () => {
    const chain = fakeGammaChain({ deposits })
    chain.failOn(
      (request) => request[0] === "state_queryStorageAt" && request.includes(`owner ${f0}`)
    )
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()
    chain.failOn(() => false)

    expect(emits.map(view)).toEqual([{ balances: BALANCES, errors: [] }])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "Failed to read gamma API key owners on bittensor: no deposit shows as lent",
        { err: new Error("rpc down") },
      ],
    ])

    await tick()
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([f1])],
      ["state_queryStorageAt", `deposit 51 ${apiKey}`, ...owners(f1, apiKey)],
      ["get_gamma_deposits_for_coldkey", f1],
    ])
    await tick()
    expect(chain.takeRequests()).toEqual([])
    expect(emits).toHaveLength(1)
    subscription.unsubscribe()
  })

  it("emits a deposit as balance when its key gets linked to the funder, without a request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ owners: { [apiKey]: f1 } })
    await settle()

    expect(emits.map(view).at(-1)?.balances[1]).toEqual([
      f1,
      [
        [f1, 5n, "balance"],
        [apiKey, 9n, "balance"],
      ],
      null,
    ])
    expect(chain.takeRequests()).toEqual([])
    subscription.unsubscribe()
  })

  it("emits a borrowed-only balance when it appears and when the lender takes it back, with one call and then none", async () => {
    const withoutB1 = deposits.filter(({ hotkey }) => hotkey !== b1)
    const chain = fakeGammaChain({ deposits: withoutB1 })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits })
    await settle()
    const appeared = chain.takeRequests()
    chain.set({ deposits: withoutB1 })
    await settle()

    expect(emits.map((results) => view(results).balances.at(-1))).toEqual([
      [b0, [], 7n],
      [b1, [], 7n],
      [b0, [], 7n],
    ])
    expect(appeared).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([b1])],
      ["get_gamma_deposit", 51, b1],
    ])
    expect(chain.takeRequests()).toEqual([])
    subscription.unsubscribe()
  })

  it("sends nothing when a reconnected endpoint pushes every value again", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.reconnect()
    await settle()

    expect(chain.takeRequests()).toEqual([])
    expect(emits).toHaveLength(1)
    subscription.unsubscribe()
  })

  it("keeps the old value while the best block is behind a pushed change, and reads it on the next tick", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.holdBestBlock(true)
    chain.set({ deposits: withDeposit({ ...depositOn(b1), balance: 6n }) })
    await settle()

    expect(chain.takeRequests()).toEqual([...PIN, ["state_queryStorageAt", ...stage1([b1])]])
    expect(emits).toHaveLength(1)

    chain.holdBestBlock(false)
    await tick()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([b1])],
      ["get_gamma_deposit", 51, b1],
    ])
    expect(emits.map(view).at(-1)?.balances.at(-1)).toEqual([b1, [], 6n])
    subscription.unsubscribe()
  })
})

describe("substrate-gamma subscribeBalances timer", () => {
  it("reports a failed call's account as failed, retries it alone on each tick and emits it once it answers", async () => {
    const chain = fakeGammaChain({ deposits })
    chain.failOn((request) => request[0] === "get_gamma_deposits_for_coldkey" && request[1] === f0)
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    const retry = [
      ...PIN,
      ["state_queryStorageAt", ...stage1([f0])],
      ["state_queryStorageAt", `deposit 51 ${b0}`, ...owners(f0, b0)],
      ["get_gamma_deposits_for_coldkey", f0],
    ]
    await tick()
    expect(chain.takeRequests()).toEqual(retry)
    chain.failOn(() => false)
    await tick()
    expect(chain.takeRequests()).toEqual(retry)
    await tick()
    expect(chain.takeRequests()).toEqual([])

    expect(emits.map(view)).toEqual([
      {
        balances: BALANCES.slice(1),
        errors: [
          [
            f0,
            "Error fetching runtime call on bittensor for GammaRuntimeApi.get_gamma_deposits_for_coldkey",
          ],
        ],
      },
      { balances: BALANCES, errors: [] },
    ])
    subscription.unsubscribe()
  })

  it("reports the accounts of a read that could not start as failed, keeps the others and retries on the next tick", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()

    chain.failOn((request) => request[0] === "chain_getBlockHash")
    chain.set({ deposits: withDeposit({ ...depositOn(b1), balance: 6n }) })
    await settle()
    chain.failOn(() => false)
    await tick()

    expect(emits.map(view).slice(1)).toEqual([
      {
        balances: BALANCES.slice(0, 6),
        errors: [[b1, "Failed to read borrowed substrate-gamma on bittensor"]],
      },
      { balances: [...BALANCES.slice(0, 6), [b1, [], 6n]], errors: [] },
    ])
    subscription.unsubscribe()
  })

  it("refreshes a capped deposit on each tick, funded or borrowed, and nothing else", async () => {
    const capped = withDeposit({ ...depositOn(f3), cap: 4n, spendable: 2n }).map((deposit) =>
      deposit.hotkey === b1 ? { ...deposit, cap: 4n, spendable: 1n } : deposit
    )
    const chain = fakeGammaChain({ deposits: capped })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({
      deposits: capped.map((deposit) =>
        deposit.hotkey === f3 ? { ...deposit, spendable: 4n } : deposit
      ),
    })
    await settle()
    expect(chain.takeRequests()).toEqual([])

    const refresh = [
      ...PIN,
      ["state_queryStorageAt", ...stage1([f3, b1])],
      ["state_queryStorageAt", ...owners(f3)],
      ["get_gamma_deposits_for_coldkey", f3],
      ["get_gamma_deposit", 51, b1],
    ]
    await tick()
    expect(chain.takeRequests()).toEqual(refresh)
    await tick()
    expect(chain.takeRequests()).toEqual(refresh)

    expect(
      emits.map(({ success }) =>
        success
          .filter(({ address }) => address === f3)
          .flatMap((balance) => getGammaDeposits(balance).map(({ spendable }) => spendable))
      )
    ).toEqual([[2n], [4n]])
    subscription.unsubscribe()
  })
})

describe("substrate-gamma subscribeBalances during a read", () => {
  it("runs exactly one refresh after a read that outlasts several ticks and pushes", async () => {
    const capped = withDeposit({ ...depositOn(f3), cap: 4n, spendable: 2n })
    const chain = fakeGammaChain({ deposits: capped })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.stall((request) => request[0] === "get_gamma_deposit")
    chain.set({ deposits: capped.map((d) => (d.hotkey === b1 ? { ...d, balance: 6n } : d)) })
    await settle()
    await tick()
    chain.set({ deposits: capped.map((d) => (d.hotkey === b1 ? { ...d, balance: 5n } : d)) })
    await tick()
    await tick()
    chain.release()
    await settle()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([b1])],
      ["get_gamma_deposit", 51, b1],
      ...PIN,
      ["state_queryStorageAt", ...stage1([f3, b1])],
      ["state_queryStorageAt", ...owners(f3)],
      ["get_gamma_deposits_for_coldkey", f3],
      ["get_gamma_deposit", 51, b1],
    ])
    expect(emits.map(view).at(-1)?.balances.at(-1)).toEqual([b1, [], 5n])
    subscription.unsubscribe()
  })

  it("reads a change pushed during a read once that read ends", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.stall((request) => request[0] === "get_gamma_deposit")
    chain.set({ deposits: withDeposit({ ...depositOn(b1), balance: 6n }) })
    await settle()
    chain.set({
      deposits: withDeposit({ ...depositOn(b1), balance: 6n }).map((d) =>
        d.hotkey === f2 ? { ...d, balance: 8n } : d
      ),
    })
    chain.release()
    await settle()

    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_queryStorageAt", ...stage1([b1])],
      ["get_gamma_deposit", 51, b1],
      ...PIN,
      ["state_queryStorageAt", ...stage1([f2])],
      ["state_queryStorageAt", ...owners(f2)],
      ["get_gamma_deposits_for_coldkey", f2],
    ])
    expect(emits.map(view).at(-1)?.balances[2]).toEqual([f2, [[f2, 8n, "balance"]], null])
    subscription.unsubscribe()
  })

  it("emits nothing and sends no request after an unsubscribe during the first batch", async () => {
    const chain = fakeGammaChain({ deposits })
    chain.stall((request) => request[0] === "get_gamma_deposits_for_coldkey")
    const { emits, subscription } = subscribe(chain)
    await settle()
    expect(chain.takeRequests().slice(-4)).toEqual(
      [f0, f1, f2, f3].map((funder) => ["get_gamma_deposits_for_coldkey", funder])
    )

    subscription.unsubscribe()
    chain.release()
    await settle()
    await tick()

    expect(chain.takeRequests()).toEqual([
      ["state_unsubscribeStorage"],
      ["state_unsubscribeStorage"],
    ])
    expect(emits).toEqual([])
  })
})

describe("substrate-gamma subscribeBalances without the funder index", () => {
  it("runs the deposits call for every account at first and on each tick, keeps the lent labels and warns once", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain, {
      networkId: "no-index-sub",
      metadata: { ...miniMetadata, data: gammaMetadataWith(["GammaDeposits", "Owner"]) },
    })
    await settle()

    const polled = [
      ...PIN,
      ["state_queryStorageAt", ...stage1(accounts).slice(15)],
      ...accounts.map((account) => ["get_gamma_deposits_for_coldkey", account]),
    ]
    const ownersRead = ["state_queryStorageAt", ...owners(f0, b0, f1, apiKey, f2, f3, f4)]
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["state_subscribeStorage", ...stage1(accounts).slice(15)],
      ...polled,
      ["get_gamma_deposit", 51, b0],
      ["get_gamma_deposit", 51, b1],
      ownersRead,
    ])

    await tick()
    expect(chain.takeRequests()).toEqual([...polled, ownersRead])

    expect(emits.map(view)).toEqual([{ balances: BALANCES, errors: [] }])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "No SubtensorModule.ColdkeyGammaHotkeys in the gamma metadata of no-index-sub: every account's deposits are polled",
      ],
    ])
    subscription.unsubscribe()
  })
})

describe("substrate-gamma subscribeBalances recovery", () => {
  it("reports every pair as failed when a subscription fails, and subscribes again 30 s later", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.failSubscriptions(new Error("endpoint lost"))
    await settle()

    expect(view(emits[1])).toEqual({
      balances: [],
      errors: accounts.map((account) => [
        account,
        "Failed to fetch substrate-gamma balances on bittensor",
      ]),
    })
    expect(chain.takeRequests()).toEqual([
      ["state_unsubscribeStorage"],
      ["state_unsubscribeStorage"],
    ])

    await tick()

    expect(emits.map(view).slice(2)).toEqual([{ balances: BALANCES, errors: [] }])
    expect(
      chain
        .takeRequests()
        .slice(0, 4)
        .map(([method]) => method)
    ).toEqual([
      "chain_getBlockHash",
      "state_getRuntimeVersion",
      "state_subscribeStorage",
      "state_subscribeStorage",
    ])
    subscription.unsubscribe()
  })

  it("reports every pair as failed while the chain has no gamma support, and asks again every 30 s", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain, {
      networkId: "no-gamma-sub",
      metadata: { ...miniMetadata, data: null },
    })
    await settle()
    await tick()

    expect(emits.map(view)).toEqual([
      {
        balances: [],
        errors: accounts.map((account) => [
          account,
          "Spec 497 of no-gamma-sub has no substrate-gamma support",
        ]),
      },
    ])
    expect(chain.takeRequests()).toEqual([...PIN, ...PIN])
    subscription.unsubscribe()
  })
})
