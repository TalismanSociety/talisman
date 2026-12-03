import { beforeEach, describe, expect, it, vi } from "vitest"

import log from "../../log"
import { fixtureHex } from "./__fixtures__"
import {
  AT,
  type ChainDeposit,
  fakeGammaChain,
  metadataWithU64Owner,
} from "./__fixtures__/fakeGammaChain"
import { getMiniMetadata } from "./getMiniMetadata"
import { type GammaPair, type GammaStorage, readGammaStorage, watchGammaStorage } from "./storage"

vi.mock("../../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

// the operator's finney accounts on subnet 51: every key is linked to no coldkey
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const BORROWER = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const IDLE = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"
/** a key outside the request, linked to SINGLE */
const API_KEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const SINGLE = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"

const DEPOSITS: ChainDeposit[] = [
  { netuid: 51, hotkey: LENDER, coldkey: LENDER, balance: 204530599n },
  { netuid: 51, hotkey: BORROWER, coldkey: LENDER, balance: 198130878n },
  { netuid: 51, hotkey: API_KEY, coldkey: LENDER, balance: 198302656n },
]
const OWNERS = { [API_KEY]: SINGLE }

const PAIRS: GammaPair[] = [LENDER, BORROWER, IDLE].flatMap((account) =>
  [25, 51].map((netuid) => ({ netuid, account }))
)

const METADATA = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 498,
  metadataRpc: fixtureHex("metadata-498.scale.gz"),
}).data as `0x${string}`

const view = ({ fundedKeys, deposits, owners, held }: GammaStorage) => ({
  fundedKeys: Object.fromEntries(fundedKeys),
  deposits: Object.fromEntries(
    [...deposits].map(([slot, deposit]) => [slot, deposit && [deposit.coldkey, deposit.balance]])
  ),
  owners: owners && Object.fromEntries(owners),
  held: Object.fromEntries(held),
})

const STAGE_1 = [
  `funded keys 25 ${LENDER}`,
  `funded keys 51 ${LENDER}`,
  `funded keys 25 ${BORROWER}`,
  `funded keys 51 ${BORROWER}`,
  `funded keys 25 ${IDLE}`,
  `funded keys 51 ${IDLE}`,
  `deposit 25 ${LENDER}`,
  `deposit 51 ${LENDER}`,
  `deposit 25 ${BORROWER}`,
  `deposit 51 ${BORROWER}`,
  `deposit 25 ${IDLE}`,
  `deposit 51 ${IDLE}`,
  `held 25 ${LENDER}`,
  `held 51 ${LENDER}`,
  `held 25 ${BORROWER}`,
  `held 51 ${BORROWER}`,
  `held 25 ${IDLE}`,
  `held 51 ${IDLE}`,
]
const STAGE_2 = [
  `deposit 51 ${API_KEY}`,
  `owner ${LENDER}`,
  `owner ${BORROWER}`,
  `owner ${API_KEY}`,
]
const LENT_STORAGE = {
  fundedKeys: {
    [`25:${LENDER}`]: [],
    [`51:${LENDER}`]: [LENDER, BORROWER, API_KEY],
    [`25:${BORROWER}`]: [],
    [`51:${BORROWER}`]: [],
    [`25:${IDLE}`]: [],
    [`51:${IDLE}`]: [],
  },
  deposits: {
    [`25:${LENDER}`]: null,
    [`51:${LENDER}`]: [LENDER, 204530599n],
    [`25:${BORROWER}`]: null,
    [`51:${BORROWER}`]: [LENDER, 198130878n],
    [`25:${IDLE}`]: null,
    [`51:${IDLE}`]: null,
    [`51:${API_KEY}`]: [LENDER, 198302656n],
  },
  owners: { [LENDER]: null, [BORROWER]: null, [API_KEY]: SINGLE },
  held: {
    [`25:${LENDER}`]: 0n,
    [`51:${LENDER}`]: 0n,
    [`25:${BORROWER}`]: 0n,
    [`51:${BORROWER}`]: 0n,
    [`25:${IDLE}`]: 0n,
    [`51:${IDLE}`]: 0n,
  },
}

const read = (
  chain: ReturnType<typeof fakeGammaChain>,
  { networkId = "bittensor", metadataRpc = METADATA } = {}
) => readGammaStorage({ connector: chain.connector, networkId, metadataRpc, at: AT }, PAIRS)

beforeEach(() => vi.mocked(log.warn).mockClear())

describe("readGammaStorage", () => {
  it("reads the funder index and own deposit of every pair in one request, then the other funded deposits and the owners in a second", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })

    expect(view(await read(chain))).toEqual(LENT_STORAGE)
    expect(chain.takeRequests()).toEqual([
      ["state_queryStorageAt", ...STAGE_1],
      ["state_queryStorageAt", ...STAGE_2],
    ])
  })

  it("makes one request when no account funds a key", async () => {
    const chain = fakeGammaChain()

    expect(view(await read(chain)).owners).toEqual({})
    expect(chain.takeRequests()).toEqual([["state_queryStorageAt", ...STAGE_1]])
  })

  it("decodes a daily cap with the allowance it had at a block", async () => {
    const chain = fakeGammaChain({
      deposits: [{ ...DEPOSITS[0], cap: 100000000n, bucket: [40000000n, 900n] }],
    })

    expect((await read(chain)).deposits.get(`51:${LENDER}`)).toEqual({
      coldkey: LENDER,
      balance: 204530599n,
      dailySpendCap: { cap: 100000000n, available: 40000000n, block: 900n },
    })
  })

  it("fails when the second request fails, because it holds the funded deposits", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })
    chain.failOn((request) => request.includes(`owner ${LENDER}`))

    await expect(read(chain)).rejects.toThrow("rpc down")
  })

  it("reads no owners and warns when an owner does not decode to an address", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })

    expect(view(await read(chain, { metadataRpc: metadataWithU64Owner(METADATA) }))).toEqual({
      ...LENT_STORAGE,
      owners: null,
    })
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "Failed to read gamma API key owners on bittensor: no deposit shows as lent",
        { err: new Error(`SubtensorModule.Owner of ${API_KEY} is not an address`) },
      ],
    ])
  })
})

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

describe("watchGammaStorage", () => {
  const watch = (chain: ReturnType<typeof fakeGammaChain>) => {
    const emits: ReturnType<typeof view>[] = []
    const subscription = watchGammaStorage(
      { connector: chain.connector, networkId: "bittensor", metadataRpc: METADATA },
      PAIRS
    ).subscribe((storage) => emits.push(view(storage)))
    return { emits, subscription }
  }

  it("subscribes to stage 1, then to stage 2 for the keys it lists, and emits once both answered", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })
    const { emits, subscription } = watch(chain)
    await settle()

    expect(emits).toEqual([LENT_STORAGE])
    expect(chain.takeRequests()).toEqual([
      ["state_subscribeStorage", ...STAGE_1],
      ["state_subscribeStorage", ...STAGE_2],
    ])

    subscription.unsubscribe()
    await settle()
    expect(chain.takeRequests()).toEqual([
      ["state_unsubscribeStorage"],
      ["state_unsubscribeStorage"],
    ])
  })

  it("emits a spend on a borrowed slot, a top-up of a lent key and a new owner without a new request", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })
    const { emits, subscription } = watch(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: [DEPOSITS[0], { ...DEPOSITS[1], balance: 100000000n }, DEPOSITS[2]] })
    await settle()
    chain.set({
      deposits: [
        DEPOSITS[0],
        { ...DEPOSITS[1], balance: 100000000n },
        { ...DEPOSITS[2], balance: 298302656n },
      ],
    })
    await settle()
    chain.set({ owners: { [API_KEY]: LENDER } })
    await settle()

    expect(
      emits
        .slice(1)
        .map(({ deposits, owners }) => [
          deposits[`51:${BORROWER}`],
          deposits[`51:${API_KEY}`],
          owners?.[API_KEY],
        ])
    ).toEqual([
      [[LENDER, 100000000n], [LENDER, 198302656n], SINGLE],
      [[LENDER, 100000000n], [LENDER, 298302656n], SINGLE],
      [[LENDER, 100000000n], [LENDER, 298302656n], LENDER],
    ])
    expect(chain.takeRequests()).toEqual([])
    subscription.unsubscribe()
  })

  it("subscribes to stage 2 again when a funder opens a deposit, and emits once the new key's owner is read", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS.slice(0, 2), owners: OWNERS })
    const { emits, subscription } = watch(chain)
    await settle()
    chain.takeRequests()

    chain.set({ deposits: DEPOSITS })
    await settle()

    expect(emits.map(({ fundedKeys, owners }) => [fundedKeys?.[`51:${LENDER}`], owners])).toEqual([
      [[LENDER, BORROWER], { [LENDER]: null, [BORROWER]: null }],
      [[LENDER, BORROWER, API_KEY], LENT_STORAGE.owners],
    ])
    expect(chain.takeRequests()).toEqual([
      ["state_subscribeStorage", ...STAGE_2],
      ["state_unsubscribeStorage"],
    ])
    subscription.unsubscribe()
  })

  it("errors when a subscription reports an error", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS })
    const errors: unknown[] = []
    watchGammaStorage(
      { connector: chain.connector, networkId: "bittensor", metadataRpc: METADATA },
      PAIRS
    ).subscribe({ error: (error) => errors.push(error) })
    await settle()

    chain.failSubscriptions(new Error("endpoint lost"))

    expect(errors).toEqual([new Error("endpoint lost")])
  })
})
