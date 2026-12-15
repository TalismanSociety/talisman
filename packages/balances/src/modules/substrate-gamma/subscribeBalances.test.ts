import type { ChaindataProvider } from "@talismn/chaindata-provider"
import { of } from "rxjs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BalancesProvider } from "../../BalancesProvider"
import { getRawTotalPlanck } from "../../classes"
import log from "../../log"
import { deriveMiniMetadataId } from "../../types"
import type { FetchBalanceResults, TokensWithAddresses } from "../../types/IBalanceModule"
import { BALANCE_MODULES } from "../index"
import { fixtureHex } from "./__fixtures__"
import {
  type ChainDeposit,
  fakeGammaChain,
  fifteenGammaAccounts,
  metadataAtVersion,
} from "./__fixtures__/fakeGammaChain"
import { getGammaPositions } from "./deposits"
import { getMiniMetadata } from "./getMiniMetadata"
import { subscribeBalances } from "./subscribeBalances"

vi.mock("../../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const miniMetadata = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 498,
  metadataRpc: fixtureHex("metadata-498.scale.gz"),
})

const { accounts, funders, borrowers, apiKey, newKey, deposits } = fifteenGammaAccounts()
const [f0, f1, f2, f3, f4] = funders
const [b0, b1] = borrowers

const subscribe = (
  chain: ReturnType<typeof fakeGammaChain>,
  { networkId = "bittensor", metadata = miniMetadata, addresses = accounts } = {}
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
        addresses,
      ],
    ],
    connector: chain.connector,
    miniMetadata: { ...metadata, chainId: networkId },
  }).subscribe((results) => emits.push(results))
  return { emits, subscription }
}

const view = ({ success, errors }: FetchBalanceResults) => ({
  balances: success.map((balance) => {
    const { deposits, borrowed } = getGammaPositions(balance)
    return [
      balance.address,
      deposits.map(({ hotkey, balance, ownership }) => [hotkey, balance, ownership]),
      borrowed?.balance ?? null,
    ]
  }),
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

const PIN = [["chain_getBlockHash"], ["state_getRuntimeVersion"], ["chain_getHeader", "at"]]
const SUBSCRIBE = [["state_subscribeRuntimeVersion"], ...PIN]
const UNSUBSCRIBE = [["state_unsubscribeRuntimeVersion"], ["state_unsubscribeStorage"]]
const stage1 = (addresses: string[]) => [
  ...addresses.map((address) => `funded keys 51 ${address}`),
  ...addresses.map((address) => `deposit 51 ${address}`),
  ...addresses.map((address) => `held 51 ${address}`),
]
const owners = (...keys: string[]) => keys.map((key) => `owner ${key}`)
const STAGE_2 = [
  ...stage1(accounts),
  `deposit 51 ${apiKey}`,
  ...owners(f0, b0, f1, apiKey, f2, f3, f4),
]

const BALANCES = [
  [
    f0,
    [
      [f0, 5n, "own"],
      [b0, 7n, "lent"],
    ],
    null,
  ],
  [
    f1,
    [
      [f1, 5n, "own"],
      [apiKey, 9n, "lent"],
    ],
    null,
  ],
  [f2, [[f2, 5n, "own"]], null],
  [f3, [[f3, 5n, "own"]], null],
  [f4, [[f4, 5n, "own"]], null],
  [b0, [], 7n],
  [b1, [], 7n],
]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] })
  vi.mocked(log.warn).mockClear()
})
afterEach(() => vi.useRealTimers())

describe("substrate-gamma subscribeBalances", () => {
  it("publishes a small held credit change through the provider without another storage push", async () => {
    const network = { id: "bittensor", platform: "polkadot", account: "*25519", specVersion: 498 }
    const token = {
      id: "bittensor:substrate-gamma:51",
      type: "substrate-gamma",
      networkId: network.id,
      platform: network.platform,
      netuid: 51,
    }
    const metadata = BALANCE_MODULES.filter((mod) => mod.platform === "polkadot").map(
      ({ type }) => {
        const id = deriveMiniMetadataId({ chainId: network.id, specVersion: 498, source: type })
        return [
          id,
          type === token.type ? miniMetadata : { ...miniMetadata, id, source: type, data: null },
        ]
      }
    )
    const chaindata = {
      getNetworksMapById$: () => of({ [network.id]: network }),
      getNetworkById$: () => of(network),
      getTokensMapById$: () => of({ [token.id]: token }),
      miniMetadatasMapById$: of(Object.fromEntries(metadata)),
    } as unknown as ChaindataProvider
    const held = (credits: bigint) => ({ [`51:${f0}`]: credits * 1_000_000_000n })
    const chain = fakeGammaChain({ held: held(20000n) })
    vi.spyOn(chain.connector, "send").mockResolvedValueOnce({ specVersion: 498 })
    const provider = new BalancesProvider(chaindata, { substrate: chain.connector })
    const totals: bigint[] = []
    const subscription = provider.getBalances$({ [token.id]: [f0] }).subscribe(({ balances }) => {
      totals.push(...balances.map(getRawTotalPlanck))
    })
    await settle()
    await vi.advanceTimersByTimeAsync(200)
    chain.set({ held: held(19999n) })
    await settle()
    await vi.advanceTimersByTimeAsync(200)
    subscription.unsubscribe()
    await vi.advanceTimersByTimeAsync(0)
    expect(totals).toEqual([20_000_000_000_000n, 19_999_000_000_000n])
  })

  it("replaces the initial subscription with a complete snapshot for 15 accounts, and sends nothing on a timer tick", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()

    expect(emits.map(view)).toEqual([{ balances: BALANCES, errors: [] }])
    expect(chain.takeRequests()).toEqual([
      ...SUBSCRIBE,
      ["state_subscribeStorage", ...stage1(accounts)],
      ["state_subscribeStorage", ...STAGE_2],
      ["state_unsubscribeStorage"],
    ])

    await tick()
    await tick()
    expect(chain.takeRequests()).toEqual([])
    expect(emits).toHaveLength(1)

    subscription.unsubscribe()
    await tick()
    expect(chain.takeRequests()).toEqual(UNSUBSCRIBE)
  })

  it("sends nothing but the first subscription's request for accounts without gamma", async () => {
    const chain = fakeGammaChain()
    const { emits, subscription } = subscribe(chain)
    await settle()
    await tick()

    expect(emits.map(view)).toEqual([{ balances: [], errors: [] }])
    expect(chain.takeRequests()).toEqual([
      ...SUBSCRIBE,
      ["state_subscribeStorage", ...stage1(accounts)],
    ])
    subscription.unsubscribe()
  })

  it("emits a spend on a borrowed key as the lender's deposit and the borrower's borrowed gamma at once, without a request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: withDeposit({ ...depositOn(b0), balance: 6n }) })
    await settle()

    expect(chain.takeRequests()).toEqual([])
    expect(emits.map(view).at(-1)?.balances).toEqual([
      [
        f0,
        [
          [f0, 5n, "own"],
          [b0, 6n, "lent"],
        ],
        null,
      ],
      ...BALANCES.slice(1, 5),
      [b0, [], 6n],
      BALANCES[6],
    ])
    expect(emits).toHaveLength(2)
    subscription.unsubscribe()
  })

  it("retries when subscribing to a newly funded key fails", async () => {
    const chain = fakeGammaChain({ held: { [`51:${f1}`]: 10n } })
    const { emits, subscription } = subscribe(chain)
    await settle()

    chain.failOn(([method]) => method === "state_subscribeStorage")
    chain.set({ held: {}, deposits: [{ ...depositOn(apiKey), balance: 10n }] })
    await settle()
    expect(emits.at(-1)?.errors).toHaveLength(accounts.length)

    chain.failOn(() => false)
    await tick()
    chain.set({ deposits: [{ ...depositOn(apiKey), balance: 9n }] })
    await settle()
    subscription.unsubscribe()

    expect(emits.at(-1)?.errors).toEqual([])
    expect(getRawTotalPlanck(emits.at(-1)!.success.find((b) => b.address === f1)!)).toBe(9n)
  })

  it("preserves the total when held credits move to an existing external key", async () => {
    const chain = fakeGammaChain({ deposits, held: { [`51:${f1}`]: 10n } })
    const { emits, subscription } = subscribe(chain)
    await settle()

    chain.set({
      deposits: withDeposit({ ...depositOn(apiKey), balance: 14n }),
      held: { [`51:${f1}`]: 5n },
    })
    await settle()
    subscription.unsubscribe()

    expect(
      emits.map(({ success }) => getRawTotalPlanck(success.find((b) => b.address === f1)!))
    ).toEqual([24n, 24n])
  })

  it("emits a lender's top-up of a key outside the request without a request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: withDeposit({ ...depositOn(apiKey), balance: 12n }) })
    await settle()

    expect(chain.takeRequests()).toEqual([])
    expect(emits.map(view).at(-1)?.balances[1]).toEqual([
      f1,
      [
        [f1, 5n, "own"],
        [apiKey, 12n, "lent"],
      ],
      null,
    ])
    subscription.unsubscribe()
  })

  it("subscribes to the new key when a funder opens a deposit, and emits it once its owner is read", async () => {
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
        ...stage1(accounts),
        `deposit 51 ${apiKey}`,
        `deposit 51 ${newKey}`,
        ...owners(f0, b0, f1, apiKey, f2, newKey, f3, f4),
      ],
      ["state_unsubscribeStorage"],
    ])
    expect(emits.map(view).at(-1)?.balances[2]).toEqual([
      f2,
      [
        [f2, 5n, "own"],
        [newKey, 3n, "lent"],
      ],
      null,
    ])
    expect(emits).toHaveLength(2)
    subscription.unsubscribe()
  })

  it("unsubscribes from the closed key and drops its deposit when a funder closes it", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: deposits.filter(({ hotkey }) => hotkey !== apiKey) })
    await settle()

    expect(chain.takeRequests()).toEqual([
      ["state_subscribeStorage", ...stage1(accounts), ...owners(f0, b0, f1, f2, f3, f4)],
      ["state_unsubscribeStorage"],
    ])
    expect(emits.map(view).at(-1)?.balances[1]).toEqual([f1, [[f1, 5n, "own"]], null])
    expect(emits).toHaveLength(2)
    subscription.unsubscribe()
  })

  it("emits an own deposit when its key gets linked to the funder, without a request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ owners: { [apiKey]: f1 } })
    await settle()

    expect(emits.map(view).at(-1)?.balances[1]).toEqual([
      f1,
      [
        [f1, 5n, "own"],
        [apiKey, 9n, "own"],
      ],
      null,
    ])
    expect(chain.takeRequests()).toEqual([])
    subscription.unsubscribe()
  })

  it("emits a borrowed-only balance when it appears and when the lender takes it back, without a request", async () => {
    const withoutB1 = deposits.filter(({ hotkey }) => hotkey !== b1)
    const chain = fakeGammaChain({ deposits: withoutB1 })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits })
    await settle()
    chain.set({ deposits: withoutB1 })
    await settle()

    expect(emits.map((results) => view(results).balances.at(-1))).toEqual([
      [b0, [], 7n],
      [b1, [], 7n],
      [b0, [], 7n],
    ])
    expect(chain.takeRequests()).toEqual([])
    subscription.unsubscribe()
  })

  it("emits held gamma when it arrives and when it is spent, without a request", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ held: { [`51:${f2}`]: 400000000n, [`51:${accounts[14]}`]: 100000000n } })
    await settle()
    chain.set({ held: { [`51:${f2}`]: 150000000n } })
    await settle()

    const heldOf = ({ success }: FetchBalanceResults) =>
      success.flatMap((balance) => {
        const { held } = getGammaPositions(balance)
        return held ? [[balance.address, held]] : []
      })
    expect(emits.map(heldOf)).toEqual([
      [],
      [
        [f2, 400000000n],
        [accounts[14], 100000000n],
      ],
      [[f2, 150000000n]],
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
})

describe("substrate-gamma subscribeBalances refill", () => {
  /** f0's own deposit, capped at 1 TAO a day, that held 0.2 TAO of allowance at block 1000 */
  const capped = (bucket: [bigint, bigint]): ChainDeposit => ({
    ...depositOn(f0),
    balance: 5000000000n,
    cap: 1000000000n,
    bucket,
  })
  const spendables = (emits: FetchBalanceResults[]) =>
    emits.map(
      ({ success }) =>
        success
          .flatMap((balance) => getGammaPositions(balance).deposits)
          .find(({ hotkey }) => hotkey === f0)?.spendable
    )

  it("fetches the block number on each tick while a deposit refills, and stops once it is full", async () => {
    const chain = fakeGammaChain({
      deposits: withDeposit(capped([200000000n, 1000n])),
      blockNumber: 1000n,
    })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.set({ blockNumber: 4600n })
    await tick()
    chain.set({ blockNumber: 9000n })
    await tick()
    await tick()

    expect(spendables(emits)).toEqual([200000000n, 700000000n, 1000000000n])
    expect(chain.takeRequests()).toEqual([["chain_getHeader"], ["chain_getHeader"]])
    subscription.unsubscribe()
  })

  it("starts fetching the block number when a spend leaves a full deposit refilling", async () => {
    const chain = fakeGammaChain({
      deposits: withDeposit(capped([1000000000n, 1000n])),
      blockNumber: 1000n,
    })
    const { emits, subscription } = subscribe(chain)
    await settle()
    await tick()
    chain.takeRequests()

    chain.set({ deposits: withDeposit(capped([0n, 1000n])), blockNumber: 1720n })
    await settle()
    await tick()

    expect(spendables(emits)).toEqual([1000000000n, 0n, 100000000n])
    expect(chain.takeRequests()).toEqual([["chain_getHeader"]])
    subscription.unsubscribe()
  })

  it("keeps the last block number and warns when fetching it fails, and fetches it on the next tick", async () => {
    const chain = fakeGammaChain({
      deposits: withDeposit(capped([200000000n, 1000n])),
      blockNumber: 1000n,
    })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.failOn(([method]) => method === "chain_getHeader")
    chain.set({ blockNumber: 4600n })
    await tick()

    expect(spendables(emits)).toEqual([200000000n])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      ["Failed to fetch the block number of bittensor", { err: new Error("rpc down") }],
    ])

    chain.failOn(() => false)
    await tick()
    expect(spendables(emits)).toEqual([200000000n, 700000000n])
    subscription.unsubscribe()
  })
})

describe("substrate-gamma subscribeBalances runtime upgrade", () => {
  it("pins the upgraded spec's block and metadata as soon as the chain pushes it, without a timer", async () => {
    const chain = fakeGammaChain({
      deposits: withDeposit({
        ...depositOn(f0),
        balance: 5000000000n,
        cap: 1000000000n,
        bucket: [200000000n, 1000n],
      }),
      blockNumber: 1000n,
      specVersion: 497,
      metadata: () => metadataAtVersion("metadata-498.scale.gz"),
    })
    const { emits, subscription } = subscribe(chain, {
      networkId: "upgrading",
      metadata: { ...miniMetadata, specVersion: 497 },
    })
    await settle()
    chain.takeRequests()

    chain.set({ specVersion: 498, blockNumber: 4600n })
    await settle()

    expect(
      emits.map(({ success }) =>
        success
          .flatMap((balance) => getGammaPositions(balance).deposits)
          .map(({ hotkey, spendable }) => [hotkey, spendable])
      )
    ).toEqual([
      [
        [f0, 200000000n],
        [b0, 7n],
        [f1, 5n],
        [apiKey, 9n],
        [f2, 5n],
        [f3, 5n],
        [f4, 5n],
      ],
      [
        [f0, 700000000n],
        [b0, 7n],
        [f1, 5n],
        [apiKey, 9n],
        [f2, 5n],
        [f3, 5n],
        [f4, 5n],
      ],
    ])
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["Metadata_metadata_at_version"],
      ["state_subscribeStorage", ...stage1(accounts)],
      ["state_unsubscribeStorage"],
      ["state_subscribeStorage", ...STAGE_2],
      ["state_unsubscribeStorage"],
    ])
    subscription.unsubscribe()
  })
})

describe("substrate-gamma subscribeBalances recovery", () => {
  it("recovers after three days of consecutive connection failures", async () => {
    const chain = fakeGammaChain({ held: { [`51:${f0}`]: 10n } })
    chain.failOn(() => true)
    const { emits, subscription } = subscribe(chain, { addresses: [f0] })
    await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000)
    expect(emits.at(-1)?.errors).toHaveLength(1)

    chain.failOn(() => false)
    await tick()
    expect(emits.at(-1)?.success.map(getRawTotalPlanck)).toEqual([10n])
    subscription.unsubscribe()
  })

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
    expect(chain.takeRequests()).toEqual(UNSUBSCRIBE)

    await tick()

    expect(emits.map(view).slice(2)).toEqual([{ balances: BALANCES, errors: [] }])
    expect(chain.takeRequests()).toEqual([
      ...SUBSCRIBE,
      ["state_subscribeStorage", ...stage1(accounts)],
      ["state_subscribeStorage", ...STAGE_2],
      ["state_unsubscribeStorage"],
    ])
    subscription.unsubscribe()
  })

  it("reports every pair as failed when the second subscription fails, and subscribes again 30 s later", async () => {
    const chain = fakeGammaChain({ deposits })
    const { emits, subscription } = subscribe(chain)
    await settle()
    chain.takeRequests()

    chain.failSubscriptions(new Error("endpoint lost"), (words) => words.startsWith("owner"))
    await settle()
    await tick()

    expect(emits.map(view).slice(1)).toEqual([
      {
        balances: [],
        errors: accounts.map((account) => [
          account,
          "Failed to fetch substrate-gamma balances on bittensor",
        ]),
      },
      { balances: BALANCES, errors: [] },
    ])
    expect(chain.takeRequests()).toEqual([
      ...UNSUBSCRIBE,
      ...SUBSCRIBE,
      ["state_subscribeStorage", ...stage1(accounts)],
      ["state_subscribeStorage", ...STAGE_2],
      ["state_unsubscribeStorage"],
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
          "Spec 498 of no-gamma-sub has no substrate-gamma support",
        ]),
      },
    ])
    expect(chain.takeRequests()).toEqual([
      ...SUBSCRIBE,
      ["state_unsubscribeRuntimeVersion"],
      ...SUBSCRIBE,
      ["state_unsubscribeRuntimeVersion"],
    ])
    subscription.unsubscribe()
  })
})
