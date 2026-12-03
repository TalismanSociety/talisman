import { beforeEach, describe, expect, it, vi } from "vitest"

import log from "../../log"
import type { TokensWithAddresses } from "../../types/IBalanceModule"
import { fixtureHex } from "./__fixtures__"
import {
  type ChainDeposit,
  fakeGammaChain,
  fifteenGammaAccounts,
  gammaMetadataWith,
  metadataAtVersion,
  metadataWithU64Owner,
  RECORDED_BLOCK,
  recordedDeposits,
  recordedOwnerLinks,
} from "./__fixtures__/fakeGammaChain"
import { getGammaDeposits } from "./deposits"
import { fetchBalances } from "./fetchBalances"
import { getMiniMetadata } from "./getMiniMetadata"

vi.mock("../../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const SINGLE = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const SINGLE_HOTKEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const PAUSED = "5CLWmDjLwkDtLQ86y9aiwfzrUCrtnnSWS9oEXianj2jMDCAo"
const PAUSED_UNLINKED_KEY = "5Cw8VV3Hu78XGCCPm3kAjFPNadwnadgRQiAH5QeYNNnCbTGG"
const PAUSED_OWN_KEY = "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK"
const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"

const METADATA_498 = fixtureHex("metadata-498.scale.gz")
const miniMetadata = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 498,
  metadataRpc: METADATA_498,
})
const LIVE_METADATA = () => metadataAtVersion("metadata-498.scale.gz")

/** mini-metadata a library that read gamma by runtime calls published for spec 497 */
const spec497MiniMetadata = {
  ...miniMetadata,
  specVersion: 497,
  data: gammaMetadataWith(["GammaDeposits", "ColdkeyGammaHotkeys", "Owner"]),
}

/** the chain as recorded at block 9597631 for SINGLE and PAUSED */
const recordedChain = (options: Parameters<typeof fakeGammaChain>[0] = {}) =>
  fakeGammaChain({
    deposits: [...recordedDeposits(SINGLE), ...recordedDeposits(PAUSED)],
    owners: recordedOwnerLinks([SINGLE, PAUSED]),
    blockNumber: RECORDED_BLOCK,
    ...options,
  })

const gammaToken = (networkId: string, netuid: number) =>
  ({
    id: `${networkId}:substrate-gamma:${netuid}`,
    type: "substrate-gamma",
    platform: "polkadot",
    networkId,
    netuid,
    symbol: `γSN${netuid}`,
    decimals: 9,
    isTransferable: false,
  }) as TokensWithAddresses[number][0]

const run = (
  chain: ReturnType<typeof fakeGammaChain>,
  addresses: string[],
  { networkId = "bittensor", metadata = miniMetadata, netuids = [25, 28] } = {}
) =>
  fetchBalances({
    networkId,
    tokensWithAddresses: netuids.map((netuid) => [gammaToken(networkId, netuid), addresses]),
    connector: chain.connector,
    miniMetadata: { ...metadata, chainId: networkId },
  })

const requestedTokenIds = (networkId: string) =>
  [25, 28].map((netuid) => `${networkId}:substrate-gamma:${netuid}`)

const errorMessages = (result: Awaited<ReturnType<typeof run>>) =>
  result.errors.map(({ tokenId, address, error }) => [tokenId, address, error.message])

const errorsForSingle = (networkId: string, message: string) =>
  requestedTokenIds(networkId).map((tokenId) => [tokenId, SINGLE, message])

/** `hotkeyOwner` undefined: the owner read did not happen */
const deposit = (
  hotkey: string,
  amount: string,
  hotkeyOwner?: string | null,
  { spendable = amount, dailySpendCap = null as string | null } = {}
) => ({
  type: "reserved",
  label: `gamma-deposit:${hotkey}`,
  amount,
  meta: {
    type: "gamma-deposit",
    hotkey,
    spendable,
    dailySpendCap,
    ...(hotkeyOwner !== undefined ? { hotkeyOwner } : {}),
  },
})

const PIN = [["chain_getBlockHash"], ["state_getRuntimeVersion"], ["chain_getHeader", "at"]]
const stage1 = (netuids: number[], addresses: string[]) => [
  "state_queryStorageAt",
  ...netuids.flatMap((netuid) => addresses.map((address) => `funded keys ${netuid} ${address}`)),
  ...netuids.flatMap((netuid) => addresses.map((address) => `deposit ${netuid} ${address}`)),
  ...netuids.flatMap((netuid) => addresses.map((address) => `held ${netuid} ${address}`)),
]
const SINGLE_READ = [
  stage1([25, 28], [SINGLE]),
  ["state_queryStorageAt", `deposit 25 ${SINGLE_HOTKEY}`, `owner ${SINGLE_HOTKEY}`],
]
const SINGLE_BALANCE = (networkId: string) => [
  [`${networkId}:substrate-gamma:25`, [deposit(SINGLE_HOTKEY, "154770370", SINGLE)]],
]
const tokenValues = ({ success }: Awaited<ReturnType<typeof run>>) =>
  success.map(({ tokenId, values }) => [tokenId, values])

beforeEach(() => vi.mocked(log.warn).mockClear())

describe("substrate-gamma fetchBalances", () => {
  it("emits one balance per address and subnet from two storage reads, and no runtime call", async () => {
    const chain = recordedChain()

    expect(await run(chain, [SINGLE, PAUSED])).toEqual({
      success: [
        {
          source: "substrate-gamma",
          status: "live",
          address: SINGLE,
          tokenId: "bittensor:substrate-gamma:25",
          networkId: "bittensor",
          values: [deposit(SINGLE_HOTKEY, "154770370", SINGLE)],
        },
        {
          source: "substrate-gamma",
          status: "live",
          address: PAUSED,
          tokenId: "bittensor:substrate-gamma:28",
          networkId: "bittensor",
          values: [
            deposit(PAUSED_UNLINKED_KEY, "9966901290", null),
            deposit(PAUSED_OWN_KEY, "250035491412", PAUSED),
          ],
        },
      ],
      errors: [],
    })
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      stage1([25, 28], [SINGLE, PAUSED]),
      [
        "state_queryStorageAt",
        `deposit 25 ${SINGLE_HOTKEY}`,
        `deposit 28 ${PAUSED_UNLINKED_KEY}`,
        `deposit 28 ${PAUSED_OWN_KEY}`,
        `owner ${SINGLE_HOTKEY}`,
        `owner ${PAUSED_UNLINKED_KEY}`,
        `owner ${PAUSED_OWN_KEY}`,
      ],
    ])
  })

  it("sends one storage read for accounts that fund nothing on the requested subnets", async () => {
    const chain = recordedChain()

    expect(await run(chain, [ALICE, SINGLE], { netuids: [28] })).toEqual({
      success: [],
      errors: [],
    })
    expect(chain.takeRequests()).toEqual([...PIN, stage1([28], [ALICE, SINGLE])])
  })

  it("reports a capped deposit's spendable amount as it refilled up to the pinned block", async () => {
    const capped = (blockNumber: bigint) =>
      run(
        fakeGammaChain({
          deposits: [
            {
              netuid: 25,
              hotkey: SINGLE_HOTKEY,
              coldkey: SINGLE,
              balance: 5000000000n,
              cap: 1000000000n,
              bucket: [200000000n, 1000n],
            },
          ],
          blockNumber,
        }),
        [SINGLE],
        { netuids: [25] }
      )
    const spendableOf = async (blockNumber: bigint) =>
      getGammaDeposits((await capped(blockNumber)).success[0]).map(
        ({ spendable, status }) => `${spendable} ${status}`
      )

    expect(await spendableOf(1000n)).toEqual(["200000000 capped"])
    expect(await spendableOf(4600n)).toEqual(["700000000 capped"])
    expect(await spendableOf(9000n)).toEqual(["1000000000 capped"])
  })

  it("emits the deposits without owners when an owner does not decode to an address", async () => {
    const chain = recordedChain()

    const result = await run(chain, [SINGLE], {
      networkId: "u64-owners",
      metadata: { ...miniMetadata, data: metadataWithU64Owner(miniMetadata.data!) },
    })

    expect(tokenValues(result)).toEqual([
      ["u64-owners:substrate-gamma:25", [deposit(SINGLE_HOTKEY, "154770370")]],
    ])
    expect(result.errors).toEqual([])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "Failed to read gamma API key owners on u64-owners: no deposit shows as lent",
        { err: new Error(`SubtensorModule.Owner of ${SINGLE_HOTKEY} is not an address`) },
      ],
    ])
  })

  it.each([
    ["first", (request: unknown[]) => request.includes(`funded keys 25 ${SINGLE}`)],
    ["second", (request: unknown[]) => request.includes(`owner ${SINGLE_HOTKEY}`)],
  ])("emits an error for every pair when the %s storage read fails", async (_, failing) => {
    const chain = recordedChain()
    chain.failOn(failing)

    const result = await run(chain, [SINGLE], { networkId: "storage-down" })

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      errorsForSingle("storage-down", "Failed to fetch substrate-gamma balances on storage-down")
    )
  })

  it("emits an error for every pair without a request when it gets no mini-metadata", async () => {
    const chain = recordedChain()

    const result = await fetchBalances({
      networkId: "bittensor",
      tokensWithAddresses: [[gammaToken("bittensor", 25), [SINGLE]]],
      connector: chain.connector,
      miniMetadata: undefined as unknown as typeof miniMetadata,
    })

    expect(errorMessages(result)).toEqual([
      ["bittensor:substrate-gamma:25", SINGLE, "Minimetadata is required for fetching balances"],
    ])
    expect(chain.takeRequests()).toEqual([])
  })

  it("decodes with metadata it builds once per spec when the mini-metadata is of an older spec", async () => {
    const chain = recordedChain({ metadata: LIVE_METADATA })
    const options = { networkId: "upgraded", metadata: spec497MiniMetadata }

    const first = await run(chain, [SINGLE], options)
    const second = await run(chain, [SINGLE], options)

    for (const result of [first, second])
      expect(tokenValues(result)).toEqual(SINGLE_BALANCE("upgraded"))
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["Metadata_metadata_at_version"],
      ...SINGLE_READ,
      ...PIN,
      ...SINGLE_READ,
    ])
  })

  it("builds metadata when an older library published the mini-metadata of the current spec", async () => {
    const chain = recordedChain({ metadata: LIVE_METADATA })

    const result = await run(chain, [SINGLE], {
      networkId: "older-library",
      metadata: { ...spec497MiniMetadata, specVersion: 498 },
    })

    expect(tokenValues(result)).toEqual(SINGLE_BALANCE("older-library"))
    expect(chain.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"], ...SINGLE_READ])
  })

  it("decodes with built metadata when the stale spec had no gamma support and the chain now has it", async () => {
    const chain = recordedChain({ metadata: LIVE_METADATA })

    const result = await run(chain, [SINGLE], {
      networkId: "gamma-enabled",
      metadata: { ...miniMetadata, specVersion: 400, data: null },
    })

    expect(tokenValues(result)).toEqual(SINGLE_BALANCE("gamma-enabled"))
    expect(result.errors).toEqual([])
    expect(chain.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"], ...SINGLE_READ])
  })

  it("emits errors without fetching metadata when the current spec has no gamma support", async () => {
    const chain = recordedChain()

    const result = await run(chain, [SINGLE], {
      networkId: "no-gamma",
      metadata: { ...miniMetadata, data: null },
    })

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      errorsForSingle("no-gamma", "Spec 498 of no-gamma has no substrate-gamma support")
    )
    expect(chain.takeRequests()).toEqual(PIN)
  })

  it("emits errors and no balances on every call while the newer spec's metadata cannot be fetched", async () => {
    const chain = recordedChain({ specVersion: 499 })

    for (const _ of [1, 2]) {
      const result = await run(chain, [SINGLE], { networkId: "unfetchable" })
      expect(result.success).toEqual([])
      expect(errorMessages(result)).toEqual(
        errorsForSingle("unfetchable", "Failed to fetch substrate-gamma balances on unfetchable")
      )
    }
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["Metadata_metadata_at_version"],
      ...PIN,
      ["Metadata_metadata_at_version"],
    ])
  })

  it("emits errors and no balances when the newer spec has no gamma storage", async () => {
    const chain = recordedChain({
      specVersion: 2003000,
      metadata: () => metadataAtVersion("polkadot-metadata-v15.scale.gz"),
    })

    for (const _ of [1, 2]) {
      const result = await run(chain, [SINGLE], { networkId: "gamma-removed" })
      expect(result.success).toEqual([])
      expect(errorMessages(result)).toEqual(
        errorsForSingle(
          "gamma-removed",
          "Spec 2003000 of gamma-removed has no substrate-gamma support"
        )
      )
    }
    expect(chain.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"], ...PIN])
  })

  it("keeps the metadata it built for one network out of another network at the same spec", async () => {
    const built = recordedChain({ metadata: LIVE_METADATA })
    const unfetchable = recordedChain()

    await run(built, [SINGLE], { networkId: "network-a", metadata: spec497MiniMetadata })
    const result = await run(unfetchable, [SINGLE], {
      networkId: "network-b",
      metadata: spec497MiniMetadata,
    })

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      errorsForSingle("network-b", "Failed to fetch substrate-gamma balances on network-b")
    )
    expect(unfetchable.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"]])
  })

  it("fetches metadata again when a second upgrade lands in the same session", async () => {
    const options = { networkId: "upgraded-twice", metadata: spec497MiniMetadata }
    const first = recordedChain({ metadata: LIVE_METADATA })
    const second = recordedChain({
      specVersion: 2003000,
      metadata: () => metadataAtVersion("polkadot-metadata-v15.scale.gz"),
    })

    await run(first, [SINGLE], options)
    const result = await run(second, [SINGLE], options)

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      errorsForSingle(
        "upgraded-twice",
        "Spec 2003000 of upgraded-twice has no substrate-gamma support"
      )
    )
    expect(second.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"]])
  })
})

describe("substrate-gamma fetchBalances on recorded API key owners", () => {
  const LENT_KEY_FUNDER = "5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp"
  const ownerships = async (coldkey: string, netuids: number[]) => {
    const chain = fakeGammaChain({
      deposits: recordedDeposits(coldkey),
      owners: recordedOwnerLinks([coldkey]),
      blockNumber: RECORDED_BLOCK,
    })
    const { success } = await run(chain, [coldkey], { netuids })
    return success.map((balance) => [
      balance.tokenId,
      getGammaDeposits(balance).map(({ hotkey, ownership, status }) => [hotkey, ownership, status]),
    ])
  }

  it("classifies a deposit on an API key linked to another coldkey as lent", async () => {
    expect(await ownerships(LENT_KEY_FUNDER, [117])).toEqual([
      [
        "bittensor:substrate-gamma:117",
        [["5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F", "lent", "open"]],
      ],
    ])
  })

  it("keeps deposits on keys linked to the funder as balance, lends the unlinked ones and pauses a zero cap", async () => {
    expect(await ownerships(PAUSED, [28, 53])).toEqual([
      [
        "bittensor:substrate-gamma:28",
        [
          [PAUSED_UNLINKED_KEY, "lent", "open"],
          [PAUSED_OWN_KEY, "balance", "open"],
        ],
      ],
      [
        "bittensor:substrate-gamma:53",
        [
          ["5Co2v4ET4pZ4ikB7s5CDDSxjhaGuTf2rUqRhrjt8H8WTTQ1A", "lent", "open"],
          [PAUSED_OWN_KEY, "balance", "paused"],
        ],
      ],
    ])
  })
})

// the operator's finney accounts on subnet 51: every key is linked to no coldkey
const SN51_LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const SN51_BORROWER = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const SN51_BORROWER_B = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"
const SN51_DEPOSITS: ChainDeposit[] = [
  { netuid: 51, hotkey: SN51_LENDER, coldkey: SN51_LENDER, balance: 204530599n },
  { netuid: 51, hotkey: SN51_BORROWER, coldkey: SN51_LENDER, balance: 198130878n },
  { netuid: 51, hotkey: SN51_BORROWER_B, coldkey: SN51_LENDER, balance: 198302656n },
]

describe("substrate-gamma fetchBalances borrowed gamma", () => {
  it("emits a borrowed-only balance for the key the lender funded, outside the lender's total", async () => {
    const chain = fakeGammaChain({ deposits: SN51_DEPOSITS })

    expect((await run(chain, [SN51_LENDER, SN51_BORROWER], { netuids: [51] })).success).toEqual([
      {
        source: "substrate-gamma",
        status: "live",
        address: SN51_LENDER,
        tokenId: "bittensor:substrate-gamma:51",
        networkId: "bittensor",
        values: [
          deposit(SN51_LENDER, "204530599", null),
          deposit(SN51_BORROWER, "198130878", null),
          deposit(SN51_BORROWER_B, "198302656", null),
        ],
      },
      {
        source: "substrate-gamma",
        status: "live",
        address: SN51_BORROWER,
        tokenId: "bittensor:substrate-gamma:51",
        networkId: "bittensor",
        values: [
          {
            type: "extra",
            label: `gamma-borrowed:${SN51_LENDER}`,
            amount: "198130878",
            meta: {
              type: "gamma-borrowed",
              lender: SN51_LENDER,
              spendable: "198130878",
              dailySpendCap: null,
            },
          },
        ],
      },
    ])
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      stage1([51], [SN51_LENDER, SN51_BORROWER]),
      [
        "state_queryStorageAt",
        `deposit 51 ${SN51_BORROWER_B}`,
        `owner ${SN51_LENDER}`,
        `owner ${SN51_BORROWER}`,
        `owner ${SN51_BORROWER_B}`,
      ],
    ])
  })

  it("emits held gamma as the account's free amount, alone or beside its deposits", async () => {
    const chain = fakeGammaChain({
      deposits: SN51_DEPOSITS,
      held: { [`51:${SN51_LENDER}`]: 300000000n, [`51:${ALICE}`]: 250000000n },
    })

    const { success } = await run(chain, [SN51_LENDER, ALICE], { netuids: [51] })

    expect(success.map(({ address, values }) => [address, values])).toEqual([
      [
        SN51_LENDER,
        [
          deposit(SN51_LENDER, "204530599", null),
          deposit(SN51_BORROWER, "198130878", null),
          deposit(SN51_BORROWER_B, "198302656", null),
          { type: "free", label: "free", amount: "300000000" },
        ],
      ],
      [ALICE, [{ type: "free", label: "free", amount: "250000000" }]],
    ])
  })

  it("reads 15 accounts of which 5 fund and 2 borrow in two storage reads", async () => {
    const { accounts, funders, borrowers, deposits } = fifteenGammaAccounts()
    const chain = fakeGammaChain({ deposits })

    const { success, errors } = await run(chain, accounts, { netuids: [51] })

    expect(success.map(({ address }) => address)).toEqual([...funders, ...borrowers])
    expect(errors).toEqual([])
    expect(chain.takeRequests().map(([method]) => method)).toEqual([
      "chain_getBlockHash",
      "state_getRuntimeVersion",
      "chain_getHeader",
      "state_queryStorageAt",
      "state_queryStorageAt",
    ])
  })
})
