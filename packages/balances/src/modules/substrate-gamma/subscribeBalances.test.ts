import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { FetchBalanceResults, TokensWithAddresses } from "../../types/IBalanceModule"
import {
  fetchGammaHotkeyOwners,
  fetchHeldGammaDeposits,
  fetchOwnedGammaDeposits,
  type GammaDeposit,
} from "./chain"
import { getGammaBorrowed, getGammaDeposits } from "./deposits"
import { subscribeBalances } from "./subscribeBalances"

vi.mock("./chain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./chain")>()),
  fetchOwnedGammaDeposits: vi.fn(),
  fetchGammaHotkeyOwners: vi.fn(),
  fetchHeldGammaDeposits: vi.fn(),
}))

const COLDKEY = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const HOTKEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const OTHER_COLDKEY = "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6"

const depositsWithSpendable = (spendable: bigint): GammaDeposit[] => [
  {
    netuid: 25,
    hotkey: HOTKEY,
    coldkey: COLDKEY,
    balance: 154770370n,
    spendable,
    dailySpendCap: 154770370n,
  },
]

const connector = {
  send: async (_networkId: string, method: string) => {
    if (method === "chain_getBlockHash") return "0x01"
    if (method === "state_getRuntimeVersion") return { specVersion: 497 }
    throw new Error(`unexpected ${method}`)
  },
} as unknown as IChainConnectorDot

const subscribe = () =>
  subscribeBalances({
    networkId: "bittensor",
    tokensWithAddresses: [
      [
        {
          id: "bittensor:substrate-gamma:25",
          type: "substrate-gamma",
          platform: "polkadot",
          networkId: "bittensor",
          netuid: 25,
        } as TokensWithAddresses[number][0],
        [COLDKEY],
      ],
    ],
    connector,
    miniMetadata: {
      id: "gamma-497",
      source: "substrate-gamma",
      chainId: "bittensor",
      specVersion: 497,
      version: "v16",
      data: "0x00",
      extra: null,
    },
  })

describe("substrate-gamma subscribeBalances", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(fetchOwnedGammaDeposits).mockReset()
    vi.mocked(fetchGammaHotkeyOwners)
      .mockReset()
      .mockResolvedValue(new Map([[HOTKEY, COLDKEY]]))
    vi.mocked(fetchHeldGammaDeposits).mockReset().mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  it("polls every 30 s and emits only when a poll reads different deposits", async () => {
    vi.mocked(fetchOwnedGammaDeposits)
      .mockResolvedValueOnce(new Map([[COLDKEY, depositsWithSpendable(154770370n)]]))
      .mockResolvedValueOnce(new Map([[COLDKEY, depositsWithSpendable(154770370n)]]))
      .mockResolvedValueOnce(new Map([[COLDKEY, depositsWithSpendable(100000000n)]]))

    const emits: FetchBalanceResults[] = []
    const subscription = subscribe().subscribe((results) => emits.push(results))
    const spendables = () =>
      emits.map(({ success }) =>
        success.flatMap((balance) => getGammaDeposits(balance).map((d) => d.spendable))
      )

    await vi.advanceTimersByTimeAsync(0)
    expect(spendables()).toEqual([[154770370n]])

    await vi.advanceTimersByTimeAsync(29_999)
    expect(vi.mocked(fetchOwnedGammaDeposits)).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(vi.mocked(fetchOwnedGammaDeposits)).toHaveBeenCalledTimes(2)
    expect(spendables()).toEqual([[154770370n]])

    await vi.advanceTimersByTimeAsync(30_000)
    expect(spendables()).toEqual([[154770370n], [100000000n]])

    subscription.unsubscribe()
  })
  it("emits when only the coldkey linked to an API key changes", async () => {
    vi.mocked(fetchOwnedGammaDeposits).mockResolvedValue(
      new Map([[COLDKEY, depositsWithSpendable(154770370n)]])
    )
    vi.mocked(fetchGammaHotkeyOwners)
      .mockResolvedValueOnce(new Map([[HOTKEY, COLDKEY]]))
      .mockResolvedValueOnce(new Map([[HOTKEY, OTHER_COLDKEY]]))

    const emits: FetchBalanceResults[] = []
    const subscription = subscribe().subscribe((results) => emits.push(results))
    const ownerships = () =>
      emits.map(({ success }) =>
        success.flatMap((balance) => getGammaDeposits(balance).map((d) => d.ownership))
      )

    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(ownerships()).toEqual([["balance"], ["lent"]])

    subscription.unsubscribe()
  })

  it("emits a borrowed-only balance when it appears, when its amount changes and when the lender takes it back", async () => {
    const borrowed = (balance: bigint): GammaDeposit => ({
      netuid: 25,
      hotkey: COLDKEY,
      coldkey: OTHER_COLDKEY,
      balance,
      spendable: balance,
      dailySpendCap: null,
    })
    vi.mocked(fetchOwnedGammaDeposits).mockResolvedValue(new Map([[COLDKEY, []]]))
    vi.mocked(fetchHeldGammaDeposits)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([borrowed(198130878n)])
      .mockResolvedValueOnce([borrowed(198130878n)])
      .mockResolvedValueOnce([borrowed(100000000n)])
      .mockResolvedValueOnce([])

    const emits: FetchBalanceResults[] = []
    const subscription = subscribe().subscribe((results) => emits.push(results))
    const borrowedAmounts = () =>
      emits.map(({ success }) =>
        success.map((balance) => [balance.address, getGammaBorrowed(balance)?.balance])
      )

    for (const _ of [1, 2, 3, 4]) await vi.advanceTimersByTimeAsync(30_000)

    expect(borrowedAmounts()).toEqual([[], [[COLDKEY, 198130878n]], [[COLDKEY, 100000000n]], []])
    expect(vi.mocked(fetchHeldGammaDeposits).mock.calls[0][0].slots).toEqual([
      { netuid: 25, hotkey: COLDKEY },
    ])

    subscription.unsubscribe()
  })
})
