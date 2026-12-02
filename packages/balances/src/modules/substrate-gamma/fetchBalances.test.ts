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

const miniMetadata = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 497,
  metadataRpc: fixtureHex("metadata-497.scale.gz"),
})

const staleMiniMetadata = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 488,
  metadataRpc: fixtureHex("metadata-488.scale.gz"),
})

/** the chain as recorded at block 9597631 for SINGLE and PAUSED */
const recordedChain = (options: Parameters<typeof fakeGammaChain>[0] = {}) =>
  fakeGammaChain({
    deposits: [...recordedDeposits(SINGLE), ...recordedDeposits(PAUSED)],
    owners: recordedOwnerLinks([SINGLE, PAUSED]),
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

/** `hotkeyOwner` undefined: the owner read did not happen */
const deposit = (hotkey: string, amount: string, hotkeyOwner?: string | null) => ({
  type: "reserved",
  label: `gamma-deposit:${hotkey}`,
  amount,
  meta: {
    type: "gamma-deposit",
    hotkey,
    spendable: amount,
    dailySpendCap: null,
    ...(hotkeyOwner !== undefined ? { hotkeyOwner } : {}),
  },
})

const PIN = [["chain_getBlockHash"], ["state_getRuntimeVersion"]]
const stage1 = (netuids: number[], addresses: string[]) => [
  "state_queryStorageAt",
  ...netuids.flatMap((netuid) => addresses.map((address) => `funded keys ${netuid} ${address}`)),
  ...netuids.flatMap((netuid) => addresses.map((address) => `deposit ${netuid} ${address}`)),
]
const SINGLE_READ = [
  stage1([25, 28], [SINGLE]),
  ["state_queryStorageAt", `deposit 25 ${SINGLE_HOTKEY}`, `owner ${SINGLE_HOTKEY}`],
  ["get_gamma_deposits_for_coldkey", SINGLE],
]

beforeEach(() => vi.mocked(log.warn).mockClear())

describe("substrate-gamma fetchBalances", () => {
  it("emits one balance per address and subnet, and a token for a subnet nobody requested", async () => {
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
      dynamicTokens: [
        {
          id: "bittensor:substrate-gamma:53",
          type: "substrate-gamma",
          platform: "polkadot",
          networkId: "bittensor",
          netuid: 53,
          isDefault: true,
          symbol: "γSN53",
          decimals: 9,
          name: "SN53 credits",
          isTransferable: false,
        },
      ],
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
      ["get_gamma_deposits_for_coldkey", SINGLE],
      ["get_gamma_deposits_for_coldkey", PAUSED],
    ])
  })

  it("runs no runtime call for an account that funds nothing on the requested subnets, so reports no token for its other subnets", async () => {
    const chain = recordedChain()

    expect(await run(chain, [ALICE, SINGLE], { netuids: [28] })).toEqual({
      success: [],
      errors: [],
      dynamicTokens: [],
    })
    expect(chain.takeRequests()).toEqual([...PIN, stage1([28], [ALICE, SINGLE])])
  })

  it("emits an error for each requested token of a coldkey whose call failed and keeps the others", async () => {
    const chain = recordedChain()
    chain.failOn((request) => request[1] === PAUSED)

    const result = await run(chain, [SINGLE, PAUSED])

    expect(result.success.map(({ address, tokenId }) => [address, tokenId])).toEqual([
      [SINGLE, "bittensor:substrate-gamma:25"],
    ])
    expect(errorMessages(result)).toEqual(
      requestedTokenIds("bittensor").map((tokenId) => [
        tokenId,
        PAUSED,
        "Error fetching runtime call on bittensor for GammaRuntimeApi.get_gamma_deposits_for_coldkey",
      ])
    )
  })

  it("emits an error for every pair when the first storage read fails", async () => {
    const chain = recordedChain()
    chain.failOn((request) => request[0] === "state_queryStorageAt")

    const result = await run(chain, [SINGLE, PAUSED], { networkId: "storage-down" })

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      requestedTokenIds("storage-down").flatMap((tokenId) =>
        [SINGLE, PAUSED].map((address) => [
          tokenId,
          address,
          "Failed to fetch substrate-gamma balances on storage-down",
        ])
      )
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

  it("decodes with metadata it fetches once per spec when the pinned block runs a newer spec", async () => {
    const chain = recordedChain({ metadata: () => metadataAtVersion("metadata-497.scale.gz") })
    const options = { networkId: "upgraded", metadata: staleMiniMetadata }

    const first = await run(chain, [SINGLE], options)
    const second = await run(chain, [SINGLE], options)

    for (const result of [first, second])
      expect(result.success.map(({ tokenId, values }) => [tokenId, values])).toEqual([
        ["upgraded:substrate-gamma:25", [deposit(SINGLE_HOTKEY, "154770370", SINGLE)]],
      ])
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["Metadata_metadata_at_version"],
      ...SINGLE_READ,
      ...PIN,
      ...SINGLE_READ,
    ])
  })

  it("decodes with fetched metadata when the stale spec had no gamma support and the chain now has it", async () => {
    const chain = recordedChain({ metadata: () => metadataAtVersion("metadata-497.scale.gz") })

    const result = await run(chain, [SINGLE], {
      networkId: "gamma-enabled",
      metadata: { ...miniMetadata, specVersion: 400, data: null },
    })

    expect(result.success.map(({ tokenId, values }) => [tokenId, values])).toEqual([
      ["gamma-enabled:substrate-gamma:25", [deposit(SINGLE_HOTKEY, "154770370", SINGLE)]],
    ])
    expect(result.errors).toEqual([])
    expect(chain.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"], ...SINGLE_READ])
  })

  it("reads deposits without owners from mini-metadata published before it kept Owner, and warns once", async () => {
    const chain = recordedChain()
    const options = {
      networkId: "no-owner",
      metadata: {
        ...miniMetadata,
        data: gammaMetadataWith(["GammaDeposits", "ColdkeyGammaHotkeys"]),
      },
    }

    const first = await run(chain, [SINGLE], options)
    const second = await run(chain, [SINGLE], options)

    for (const result of [first, second]) {
      expect(result.success.map(({ tokenId, values }) => [tokenId, values])).toEqual([
        ["no-owner:substrate-gamma:25", [deposit(SINGLE_HOTKEY, "154770370")]],
      ])
      expect(result.errors).toEqual([])
    }
    const read = [
      ...PIN,
      stage1([25, 28], [SINGLE]),
      ["state_queryStorageAt", `deposit 25 ${SINGLE_HOTKEY}`],
      ["get_gamma_deposits_for_coldkey", SINGLE],
    ]
    expect(chain.takeRequests()).toEqual([...read, ...read])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      ["No SubtensorModule.Owner in the gamma metadata of no-owner: no deposit shows as lent"],
    ])
  })

  it("emits the deposits without owners when the owner read fails", async () => {
    const chain = recordedChain()
    chain.failOn((request) => request.includes(`owner ${SINGLE_HOTKEY}`))

    const result = await run(chain, [SINGLE, PAUSED], { networkId: "owners-down" })

    expect(
      result.success.map(({ address, tokenId, values }) => [address, tokenId, values])
    ).toEqual([
      [SINGLE, "owners-down:substrate-gamma:25", [deposit(SINGLE_HOTKEY, "154770370")]],
      [
        PAUSED,
        "owners-down:substrate-gamma:28",
        [deposit(PAUSED_UNLINKED_KEY, "9966901290"), deposit(PAUSED_OWN_KEY, "250035491412")],
      ],
    ])
    expect(result.errors).toEqual([])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "Failed to read gamma API key owners on owners-down: no deposit shows as lent",
        { err: new Error("rpc down") },
      ],
    ])
  })

  it("emits errors without fetching metadata when the current spec has no gamma support", async () => {
    const chain = recordedChain()

    const result = await run(chain, [SINGLE], {
      networkId: "no-gamma",
      metadata: { ...miniMetadata, data: null },
    })

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      requestedTokenIds("no-gamma").map((tokenId) => [
        tokenId,
        SINGLE,
        "Spec 497 of no-gamma has no substrate-gamma support",
      ])
    )
    expect(chain.takeRequests()).toEqual(PIN)
  })

  it("emits errors and no balances on every call while the newer spec's metadata cannot be fetched", async () => {
    const chain = recordedChain({ specVersion: 498 })

    for (const _ of [1, 2]) {
      const result = await run(chain, [SINGLE], { networkId: "unfetchable" })
      expect(result.success).toEqual([])
      expect(errorMessages(result)).toEqual(
        requestedTokenIds("unfetchable").map((tokenId) => [
          tokenId,
          SINGLE,
          "Failed to fetch substrate-gamma balances on unfetchable",
        ])
      )
    }
    expect(chain.takeRequests()).toEqual([
      ...PIN,
      ["Metadata_metadata_at_version"],
      ...PIN,
      ["Metadata_metadata_at_version"],
    ])
  })

  it("emits errors and no balances when the newer spec has no gamma runtime api", async () => {
    const chain = recordedChain({
      specVersion: 2003000,
      metadata: () => metadataAtVersion("polkadot-metadata-v15.scale.gz"),
    })

    for (const _ of [1, 2]) {
      const result = await run(chain, [SINGLE], { networkId: "gamma-removed" })
      expect(result.success).toEqual([])
      expect(errorMessages(result)).toEqual(
        requestedTokenIds("gamma-removed").map((tokenId) => [
          tokenId,
          SINGLE,
          "Spec 2003000 of gamma-removed has no substrate-gamma support",
        ])
      )
    }
    expect(chain.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"], ...PIN])
  })

  it("keeps the metadata it fetched for one network out of another network at the same spec", async () => {
    const fetched = recordedChain({ metadata: () => metadataAtVersion("metadata-497.scale.gz") })
    const unfetchable = recordedChain()

    await run(fetched, [SINGLE], { networkId: "network-a", metadata: staleMiniMetadata })
    const result = await run(unfetchable, [SINGLE], {
      networkId: "network-b",
      metadata: staleMiniMetadata,
    })

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      requestedTokenIds("network-b").map((tokenId) => [
        tokenId,
        SINGLE,
        "Failed to fetch substrate-gamma balances on network-b",
      ])
    )
    expect(unfetchable.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"]])
  })

  it("fetches metadata again when a second upgrade lands in the same session", async () => {
    const options = { networkId: "upgraded-twice", metadata: staleMiniMetadata }
    const first = recordedChain({ metadata: () => metadataAtVersion("metadata-497.scale.gz") })
    const second = recordedChain({
      specVersion: 2003000,
      metadata: () => metadataAtVersion("polkadot-metadata-v15.scale.gz"),
    })

    await run(first, [SINGLE], options)
    const result = await run(second, [SINGLE], options)

    expect(result.success).toEqual([])
    expect(errorMessages(result)).toEqual(
      requestedTokenIds("upgraded-twice").map((tokenId) => [
        tokenId,
        SINGLE,
        "Spec 2003000 of upgraded-twice has no substrate-gamma support",
      ])
    )
    expect(second.takeRequests()).toEqual([...PIN, ["Metadata_metadata_at_version"]])
  })
})

describe("substrate-gamma fetchBalances without the funder index", () => {
  const metadata = { ...miniMetadata, data: gammaMetadataWith(["GammaDeposits", "Owner"]) }

  it("runs the deposits call for every account, reads the owners of the keys it returns, and warns once", async () => {
    const chain = recordedChain()
    const options = { networkId: "no-index", metadata }

    const first = await run(chain, [ALICE, PAUSED], options)
    const second = await run(chain, [ALICE, PAUSED], options)

    for (const result of [first, second]) {
      expect(
        result.success.map(({ address, tokenId, values }) => [address, tokenId, values])
      ).toEqual([
        [
          PAUSED,
          "no-index:substrate-gamma:28",
          [
            deposit(PAUSED_UNLINKED_KEY, "9966901290", null),
            deposit(PAUSED_OWN_KEY, "250035491412", PAUSED),
          ],
        ],
      ])
      expect(result.errors).toEqual([])
    }
    const read = [
      ...PIN,
      ["state_queryStorageAt", ...stage1([25, 28], [ALICE, PAUSED]).slice(5)],
      ["get_gamma_deposits_for_coldkey", ALICE],
      ["get_gamma_deposits_for_coldkey", PAUSED],
      [
        "state_queryStorageAt",
        `owner ${PAUSED_UNLINKED_KEY}`,
        `owner ${PAUSED_OWN_KEY}`,
        "owner 5Co2v4ET4pZ4ikB7s5CDDSxjhaGuTf2rUqRhrjt8H8WTTQ1A",
      ],
    ]
    expect(chain.takeRequests()).toEqual([...read, ...read])
    expect(vi.mocked(log.warn).mock.calls).toEqual([
      [
        "No SubtensorModule.ColdkeyGammaHotkeys in the gamma metadata of no-index: every account's deposits are polled",
      ],
    ])
  })
})

describe("substrate-gamma fetchBalances on recorded API key owners", () => {
  const LENT_KEY_FUNDER = "5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp"
  const ownerships = async (coldkey: string, netuids: number[]) => {
    const chain = fakeGammaChain({
      deposits: recordedDeposits(coldkey),
      owners: recordedOwnerLinks([coldkey]),
    })
    const { success } = await run(chain, [coldkey], { netuids })
    return success.map((balance) => [
      balance.tokenId,
      getGammaDeposits(balance).map(({ hotkey, ownership }) => [hotkey, ownership]),
    ])
  }

  it("classifies a deposit on an API key linked to another coldkey as lent", async () => {
    expect(await ownerships(LENT_KEY_FUNDER, [117])).toEqual([
      [
        "bittensor:substrate-gamma:117",
        [["5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F", "lent"]],
      ],
    ])
  })

  it("keeps deposits on keys linked to the funder as balance and lends the unlinked ones", async () => {
    expect(await ownerships(PAUSED, [28, 53])).toEqual([
      [
        "bittensor:substrate-gamma:28",
        [
          [PAUSED_UNLINKED_KEY, "lent"],
          [PAUSED_OWN_KEY, "balance"],
        ],
      ],
      [
        "bittensor:substrate-gamma:53",
        [
          ["5Co2v4ET4pZ4ikB7s5CDDSxjhaGuTf2rUqRhrjt8H8WTTQ1A", "lent"],
          [PAUSED_OWN_KEY, "balance"],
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

const borrowedValue = (amount: string) => ({
  type: "extra",
  label: `gamma-borrowed:${SN51_LENDER}`,
  amount,
  meta: { type: "gamma-borrowed", lender: SN51_LENDER, spendable: amount, dailySpendCap: null },
})

describe("substrate-gamma fetchBalances borrowed gamma", () => {
  const runSn51 = (chain: ReturnType<typeof fakeGammaChain>) =>
    run(chain, [SN51_LENDER, SN51_BORROWER], { netuids: [51] })

  it("emits a borrowed-only balance for the key the lender funded, with one runtime call for it", async () => {
    const chain = fakeGammaChain({ deposits: SN51_DEPOSITS })

    expect((await runSn51(chain)).success).toEqual([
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
        values: [borrowedValue("198130878")],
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
      ["get_gamma_deposits_for_coldkey", SN51_LENDER],
      ["get_gamma_deposit", 51, SN51_BORROWER],
    ])
  })

  it("keeps the funded balances and reports the borrowed-only one as failed when its call fails", async () => {
    const chain = fakeGammaChain({ deposits: SN51_DEPOSITS })
    chain.failOn((request) => request[0] === "get_gamma_deposit")

    const result = await runSn51(chain)

    expect(result.success.map(({ address, values }) => [address, values])).toEqual([
      [
        SN51_LENDER,
        [
          deposit(SN51_LENDER, "204530599", null),
          deposit(SN51_BORROWER, "198130878", null),
          deposit(SN51_BORROWER_B, "198302656", null),
        ],
      ],
    ])
    expect(errorMessages(result)).toEqual([
      [
        "bittensor:substrate-gamma:51",
        SN51_BORROWER,
        "Failed to read borrowed substrate-gamma on bittensor",
      ],
    ])
  })

  it("runs 5 funded calls and 2 borrowed calls for 15 accounts of which 5 fund and 2 borrow", async () => {
    const { accounts, funders, borrowers, deposits } = fifteenGammaAccounts()
    const chain = fakeGammaChain({ deposits })

    const { success, errors } = await run(chain, accounts, { netuids: [51] })

    expect(success.map(({ address }) => address)).toEqual([...funders, ...borrowers])
    expect(errors).toEqual([])
    expect(chain.takeRequests().slice(4)).toEqual([
      ...funders.map((funder) => ["get_gamma_deposits_for_coldkey", funder]),
      ...borrowers.map((borrower) => ["get_gamma_deposit", 51, borrower]),
    ])
  })
})
