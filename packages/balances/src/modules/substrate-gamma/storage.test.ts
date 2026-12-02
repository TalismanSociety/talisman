import { decAnyMetadata, encodeMetadata } from "@talismn/scale"
import { beforeEach, describe, expect, it, vi } from "vitest"

import log from "../../log"
import { fixtureHex } from "./__fixtures__"
import {
  AT,
  type ChainDeposit,
  fakeGammaChain,
  gammaMetadataWith,
  recordedOwnerLinks,
} from "./__fixtures__/fakeGammaChain"
import { getMiniMetadata } from "./getMiniMetadata"
import {
  type GammaPair,
  type GammaStorage,
  readGammaKeyOwners,
  readGammaStorage,
  watchGammaStorage,
} from "./storage"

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
  specVersion: 497,
  metadataRpc: fixtureHex("metadata-497.scale.gz"),
}).data as `0x${string}`

const view = ({ fundedKeys, deposits, owners }: GammaStorage) => ({
  fundedKeys: fundedKeys && Object.fromEntries(fundedKeys),
  deposits: Object.fromEntries(
    [...deposits].map(([slot, deposit]) => [slot, deposit && [deposit.coldkey, deposit.balance]])
  ),
  owners: owners && Object.fromEntries(owners),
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

  it("keeps the deposit bytes, so a top-up shows as a change", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS })
    const before = (await read(chain)).deposits.get(`51:${API_KEY}`)
    chain.set({ deposits: [...DEPOSITS.slice(0, 2), { ...DEPOSITS[2], balance: 298302656n }] })
    const after = (await read(chain)).deposits.get(`51:${API_KEY}`)

    expect([before, after]).toEqual([
      {
        coldkey: LENDER,
        balance: 198302656n,
        raw: "0x183982ce80e4b52f2e80aaf36d18b1eba1a32005ffbefd952962227f2f4db309c0dbd10b0000000000",
      },
      {
        coldkey: LENDER,
        balance: 298302656n,
        raw: "0x183982ce80e4b52f2e80aaf36d18b1eba1a32005ffbefd952962227f2f4db309c0bcc7110000000000",
      },
    ])
  })

  it("reads no owners and warns when the second request fails, and keeps stage 1", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })
    chain.failOn((request) => request.includes(`owner ${LENDER}`))

    expect(view(await read(chain))).toEqual({
      ...LENT_STORAGE,
      deposits: Object.fromEntries(
        Object.entries(LENT_STORAGE.deposits).filter(([slot]) => slot !== `51:${API_KEY}`)
      ),
      owners: null,
    })
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "Failed to read gamma API key owners on bittensor: no deposit shows as lent",
        { err: new Error("rpc down") },
      ],
    ])
  })

  it("reads no funder index from mini-metadata published before it kept one, and warns once per network", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })
    const options = {
      networkId: "no-index",
      metadataRpc: gammaMetadataWith(["GammaDeposits", "Owner"]),
    }

    for (const _ of [1, 2])
      expect(view(await read(chain, options))).toEqual({
        fundedKeys: null,
        deposits: Object.fromEntries(
          Object.entries(LENT_STORAGE.deposits).filter(([slot]) => slot !== `51:${API_KEY}`)
        ),
        owners: {},
      })
    expect(chain.takeRequests()).toEqual([
      ["state_queryStorageAt", ...STAGE_1.slice(6)],
      ["state_queryStorageAt", ...STAGE_1.slice(6)],
    ])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "No SubtensorModule.ColdkeyGammaHotkeys in the gamma metadata of no-index: every account's deposits are polled",
      ],
    ])
  })

  it("reads no owners from mini-metadata published before it kept Owner, and warns once per network", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS, owners: OWNERS })
    const options = {
      networkId: "no-owner",
      metadataRpc: gammaMetadataWith(["GammaDeposits", "ColdkeyGammaHotkeys"]),
    }

    for (const _ of [1, 2])
      expect(view(await read(chain, options))).toEqual({ ...LENT_STORAGE, owners: null })
    expect(chain.takeRequests()).toEqual([
      ["state_queryStorageAt", ...STAGE_1],
      ["state_queryStorageAt", `deposit 51 ${API_KEY}`],
      ["state_queryStorageAt", ...STAGE_1],
      ["state_queryStorageAt", `deposit 51 ${API_KEY}`],
    ])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      ["No SubtensorModule.Owner in the gamma metadata of no-owner: no deposit shows as lent"],
    ])
  })
})

const metadataWithU64Owner = () => {
  const metadata = decAnyMetadata(fixtureHex("metadata-497.scale.gz"))
  if (metadata.metadata.tag !== "v15") throw new Error("expected v15 metadata")
  const { lookup, pallets } = metadata.metadata.value
  const u64 = lookup.find(({ def }) => def.tag === "primitive" && def.value.tag === "u64")
  const owner = pallets
    .find(({ name }) => name === "SubtensorModule")
    ?.storage?.items.find(({ name }) => name === "Owner")
  if (!u64 || owner?.type.tag !== "map") throw new Error("Owner or u64 not found")
  owner.type.value.value = u64.id
  return encodeMetadata(metadata)
}

describe("readGammaKeyOwners", () => {
  const PAUSED = "5CLWmDjLwkDtLQ86y9aiwfzrUCrtnnSWS9oEXianj2jMDCAo"
  const LENT_KEY_FUNDER = "5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp"
  const LENT_KEY = "5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F"
  const UNLINKED_KEY = "5Cw8VV3Hu78XGCCPm3kAjFPNadwnadgRQiAH5QeYNNnCbTGG"
  const recorded = () =>
    fakeGammaChain({ owners: recordedOwnerLinks([LENT_KEY_FUNDER, SINGLE, PAUSED]) })
  const readOwners = (chain: ReturnType<typeof fakeGammaChain>, metadataRpc = METADATA) =>
    readGammaKeyOwners(
      { connector: chain.connector, networkId: "bittensor", metadataRpc, at: AT },
      [LENT_KEY, API_KEY, UNLINKED_KEY]
    )

  it("reads the recorded owners of a lent, an own-linked and an unlinked API key in one request", async () => {
    const chain = recorded()

    expect(await readOwners(chain)).toEqual(
      new Map([
        [LENT_KEY, "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6"],
        [API_KEY, SINGLE],
        [UNLINKED_KEY, null],
      ])
    )
    expect(chain.takeRequests()).toEqual([
      ["state_queryStorageAt", `owner ${LENT_KEY}`, `owner ${API_KEY}`, `owner ${UNLINKED_KEY}`],
    ])
  })

  it("reads nothing without a request when the metadata has no Owner item", async () => {
    const chain = recorded()

    expect(await readOwners(chain, fixtureHex("polkadot-metadata-v15.scale.gz"))).toBeNull()
    expect(chain.takeRequests()).toEqual([])
  })

  it("reads nothing when an owner does not decode to an address", async () => {
    expect(await readOwners(recorded(), metadataWithU64Owner())).toBeNull()
  })

  it("reads nothing and warns when the request fails", async () => {
    const chain = recorded()
    chain.failOn(() => true)

    expect(await readOwners(chain)).toBeNull()
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "Failed to read gamma API key owners on bittensor: no deposit shows as lent",
        { err: new Error("rpc down") },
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
