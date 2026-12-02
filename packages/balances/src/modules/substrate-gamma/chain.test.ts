import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { subGammaTokenId } from "@talismn/chaindata-provider"
import { decAnyMetadata, encodeMetadata, parseMetadataRpc, toHex } from "@talismn/scale"
import { describe, expect, it } from "vitest"

import { recordedOwners } from "./__fixtures__"
import {
  fetchGammaHotkeyOwners,
  fetchHeldGammaDeposits,
  fetchOwnedGammaDeposits,
  type GammaDeposit,
  GammaWireShapeError,
} from "./chain"
import { getGammaDeposits, toGammaBalance } from "./deposits"
import { getMiniMetadata } from "./getMiniMetadata"

const FIXTURES_DIR = path.join(import.meta.dirname, "__fixtures__")
const fixtureHex = (name: string) =>
  `0x${gunzipSync(readFileSync(path.join(FIXTURES_DIR, name))).toString("hex")}` as const

const AT = "0x1111111111111111111111111111111111111111111111111111111111111111"
const SINGLE = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const SINGLE_ARG = "0xa4fd293bba8ddda9354d902fd4ed9ff0371f2f39ffd175260db696f5619d5e1c"
const SINGLE_HOTKEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const ALICE_ARG = "0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d"

const SINGLE_DEPOSITS: GammaDeposit[] = [
  {
    netuid: 25,
    hotkey: SINGLE_HOTKEY,
    coldkey: SINGLE,
    balance: 154770370n,
    spendable: 154770370n,
    dailySpendCap: null,
  },
]

const PAUSED = "5CLWmDjLwkDtLQ86y9aiwfzrUCrtnnSWS9oEXianj2jMDCAo"
const PAUSED_ARG = "0x0c0e94b8a9a1e85d782407c8ef9abd9d1837b82591597f4bd1acbb3d65e95d76"
const PAUSED_DEPOSITS: GammaDeposit[] = [
  {
    netuid: 28,
    hotkey: "5Cw8VV3Hu78XGCCPm3kAjFPNadwnadgRQiAH5QeYNNnCbTGG",
    coldkey: PAUSED,
    balance: 9966901290n,
    spendable: 9966901290n,
    dailySpendCap: null,
  },
  {
    netuid: 28,
    hotkey: "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK",
    coldkey: PAUSED,
    balance: 250035491412n,
    spendable: 250035491412n,
    dailySpendCap: null,
  },
  {
    netuid: 53,
    hotkey: "5Co2v4ET4pZ4ikB7s5CDDSxjhaGuTf2rUqRhrjt8H8WTTQ1A",
    coldkey: PAUSED,
    balance: 61829126n,
    spendable: 61829126n,
    dailySpendCap: null,
  },
  {
    netuid: 53,
    hotkey: "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK",
    coldkey: PAUSED,
    balance: 440713619892n,
    spendable: 0n,
    dailySpendCap: 0n,
  },
]

const LENDER = "5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp"
const LENT_HOTKEY = "5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F"
const LENT_HOTKEY_OWNER = "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6"

const CAPPED = "5DbyUgRHKtebU6QwbyNpYHiUqLDAZ9xHo12A84U9ER228JDM"
const CAPPED_DEPOSITS: GammaDeposit[] = [
  { netuid: 51, hotkey: CAPPED, coldkey: CAPPED, balance: 0n, spendable: 0n, dailySpendCap: null },
  {
    netuid: 53,
    hotkey: "5DoMfqSMFavvTswDuvqZ5aBHgLhNCRBkQEryb1i7dpyL2yc1",
    coldkey: CAPPED,
    balance: 14241315679n,
    spendable: 2475694444n,
    dailySpendCap: 5000000000n,
  },
  {
    netuid: 75,
    hotkey: "5Ebb8UgZaW1EcEPb5pi6gR2QhqDrqgwcaCmkHrFcNDqBRLXq",
    coldkey: CAPPED,
    balance: 1650177188n,
    spendable: 1650177188n,
    dailySpendCap: 5000000000n,
  },
  {
    netuid: 117,
    hotkey: "5CXTDHHSo4GpjFkmuQPEpwn3wvVQYWx5T3JuseKJYnKspZCz",
    coldkey: CAPPED,
    balance: 9229746190n,
    spendable: 2114388885n,
    dailySpendCap: 10000000000n,
  },
]

const stubConnector = (respond: (coldkeyArg: string) => string) => {
  const sent: { networkId: string; method: string; params: unknown[] }[] = []
  const connector = {
    send: async (networkId: string, method: string, params: unknown[]) => {
      sent.push({ networkId, method, params })
      return respond(params[1] as string)
    },
  } as unknown as IChainConnectorDot
  return { connector, sent }
}

const fetchDeposits = (
  connector: IChainConnectorDot,
  metadataRpc: `0x${string}`,
  coldkeys: string[]
) => fetchOwnedGammaDeposits({ connector, networkId: "bittensor", metadataRpc, coldkeys, at: AT })

const read = async (metadataRpc: `0x${string}`, coldkey: string, response: string) =>
  (await fetchDeposits(stubConnector(() => response).connector, metadataRpc, [coldkey])).get(
    coldkey
  )

const readDeposits = async (metadataRpc: `0x${string}`, coldkey: string, response: string) => {
  const result = await read(metadataRpc, coldkey, response)
  if (!Array.isArray(result)) throw new Error(`expected deposits, got ${result}`)
  return result
}

const METADATA_497 = fixtureHex("metadata-497.scale.gz")
const recorded = (coldkey: string) => fixtureHex(`497.${coldkey}.bin.gz`)

const encodeResponse = (metadataRpc: `0x${string}`, value: unknown) =>
  toHex(
    parseMetadataRpc(metadataRpc)
      .builder.buildRuntimeCall("GammaRuntimeApi", "get_gamma_deposits_for_coldkey")
      .value.enc(value)
  )

const metadataWithoutDepositField = (field: string) => {
  const metadata = decAnyMetadata(METADATA_497)
  if (metadata.metadata.tag !== "v15") throw new Error("expected v15 metadata")
  const depositType = metadata.metadata.value.lookup.find(
    (type) => type.path.join("::") === "pallet_subtensor::pallet::GammaDeposit"
  )
  if (depositType?.def.tag !== "composite") throw new Error("GammaDeposit not found")
  depositType.def.value = depositType.def.value.filter(({ name }) => name !== field)
  return encodeMetadata(metadata)
}

const metadataWithU64Owner = () => {
  const metadata = decAnyMetadata(METADATA_497)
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

const statusesByNetuid = (coldkey: string, deposits: GammaDeposit[]) =>
  Object.fromEntries(
    [...new Set(deposits.map(({ netuid }) => netuid))].map((netuid) => {
      const balance = toGammaBalance(
        coldkey,
        subGammaTokenId("bittensor", netuid),
        deposits.filter((deposit) => deposit.netuid === netuid),
        null,
        null
      )
      return [
        netuid,
        balance && getGammaDeposits(balance).map(({ hotkey, status }) => ({ hotkey, status })),
      ]
    })
  )

describe("fetchOwnedGammaDeposits", () => {
  it("runs the deposits call for the coldkey at the given block", async () => {
    const { connector, sent } = stubConnector(() => recorded(SINGLE))

    expect(await fetchDeposits(connector, METADATA_497, [SINGLE])).toEqual(
      new Map([[SINGLE, SINGLE_DEPOSITS]])
    )
    expect(sent).toEqual([
      {
        networkId: "bittensor",
        method: "state_call",
        params: ["GammaRuntimeApi_get_gamma_deposits_for_coldkey", SINGLE_ARG, AT],
      },
    ])
  })

  it("keeps the good coldkeys of a batch when one response is bad", async () => {
    const responses: Record<string, string> = {
      [SINGLE_ARG]: recorded(SINGLE),
      [PAUSED_ARG]: recorded(PAUSED),
      [ALICE_ARG]: recorded(SINGLE),
    }
    const { connector } = stubConnector((arg) => responses[arg])
    const result = await fetchDeposits(connector, METADATA_497, [SINGLE, PAUSED, ALICE])

    expect(result.get(SINGLE)).toEqual(SINGLE_DEPOSITS)
    expect(result.get(PAUSED)).toEqual(PAUSED_DEPOSITS)
    expect(result.get(ALICE)).toBeInstanceOf(GammaWireShapeError)
    expect(result.get(ALICE)).toHaveProperty(
      "message",
      `unsupported GammaRuntimeApi.get_gamma_deposits_for_coldkey shape: deposit coldkey ${SINGLE} is not the queried coldkey ${ALICE}`
    )
  })

  it("maps every coldkey to an error without a request on a chain without GammaRuntimeApi", async () => {
    const { connector, sent } = stubConnector(() => recorded(SINGLE))
    const result = await fetchDeposits(connector, fixtureHex("polkadot-metadata-v15.scale.gz"), [
      SINGLE,
      ALICE,
    ])

    expect(
      [...result].map(([coldkey, error]) => [coldkey, error instanceof Error && error.message])
    ).toEqual([
      [
        SINGLE,
        "Error fetching runtime call on bittensor for GammaRuntimeApi.get_gamma_deposits_for_coldkey",
      ],
      [
        ALICE,
        "Error fetching runtime call on bittensor for GammaRuntimeApi.get_gamma_deposits_for_coldkey",
      ],
    ])
    expect(sent).toEqual([])
  })

  it("ignores the extra spender field of the recorded spec 488 response", async () => {
    const coldkey = "5GeRaijjCS9pHHgHFid4MuAqMRtW1imS7arBuxeQRvgSgzyC"
    expect(
      await read(fixtureHex("metadata-488.scale.gz"), coldkey, fixtureHex(`488.${coldkey}.bin.gz`))
    ).toEqual([
      {
        netuid: 103,
        hotkey: "5GpE6BzryYDYxfnhjbQWWCj7Th1B9ak2ztoo5hBC9HEnwhUi",
        coldkey,
        balance: 0n,
        spendable: 0n,
        dailySpendCap: null,
      },
    ])
  })

  it("decodes a deposit whose daily cap holds spendable below balance", async () => {
    expect(await read(METADATA_497, SINGLE, fixtureHex("capped.synthetic.bin.gz"))).toEqual([
      {
        netuid: 25,
        hotkey: SINGLE_HOTKEY,
        coldkey: SINGLE,
        balance: 154770370n,
        spendable: 100000000n,
        dailySpendCap: 100000000n,
      },
    ])
  })

  it("rejects spendable above balance", async () => {
    const response = encodeResponse(METADATA_497, [
      {
        netuid: 25,
        hotkey: SINGLE_HOTKEY,
        deposit: { coldkey: SINGLE, balance: 1n, daily_spend_cap: undefined },
        spendable: 2n,
      },
    ])
    const result = await read(METADATA_497, SINGLE, response)

    expect(result).toBeInstanceOf(GammaWireShapeError)
    expect(result).toHaveProperty(
      "message",
      "unsupported GammaRuntimeApi.get_gamma_deposits_for_coldkey shape: spendable 2 exceeds balance 1"
    )
  })

  it("rejects a deposit without a balance field", async () => {
    const metadataRpc = metadataWithoutDepositField("balance")
    const response = encodeResponse(metadataRpc, [
      {
        netuid: 25,
        hotkey: SINGLE_HOTKEY,
        deposit: { coldkey: SINGLE, daily_spend_cap: undefined },
        spendable: 1n,
      },
    ])
    const result = await read(metadataRpc, SINGLE, response)

    expect(result).toBeInstanceOf(GammaWireShapeError)
    expect(result).toHaveProperty(
      "message",
      "unsupported GammaRuntimeApi.get_gamma_deposits_for_coldkey shape: ✖ Invalid input: expected bigint, received undefined\n  → at [0].deposit.balance"
    )
  })
})

describe("recorded spec 497 deposits", () => {
  it("shows a paused deposit beside open ones, including one on another owner's hotkey", async () => {
    const deposits = await readDeposits(METADATA_497, PAUSED, recorded(PAUSED))

    expect(deposits).toEqual(PAUSED_DEPOSITS)
    expect(statusesByNetuid(PAUSED, deposits)).toEqual({
      28: [
        { hotkey: "5Cw8VV3Hu78XGCCPm3kAjFPNadwnadgRQiAH5QeYNNnCbTGG", status: "open" },
        { hotkey: "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK", status: "open" },
      ],
      53: [
        { hotkey: "5Co2v4ET4pZ4ikB7s5CDDSxjhaGuTf2rUqRhrjt8H8WTTQ1A", status: "open" },
        { hotkey: "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK", status: "paused" },
      ],
    })
  })

  it("shows capped deposits and no balance for a subnet whose only deposit is empty", async () => {
    const deposits = await readDeposits(METADATA_497, CAPPED, recorded(CAPPED))

    expect(deposits).toEqual(CAPPED_DEPOSITS)
    expect(statusesByNetuid(CAPPED, deposits)).toEqual({
      51: null,
      53: [{ hotkey: "5DoMfqSMFavvTswDuvqZ5aBHgLhNCRBkQEryb1i7dpyL2yc1", status: "capped" }],
      75: [{ hotkey: "5Ebb8UgZaW1EcEPb5pi6gR2QhqDrqgwcaCmkHrFcNDqBRLXq", status: "open" }],
      117: [{ hotkey: "5CXTDHHSo4GpjFkmuQPEpwn3wvVQYWx5T3JuseKJYnKspZCz", status: "capped" }],
    })
  })
})

const fetchOwners = (hotkeys: string[], coldkeys: string[], metadataRpc = METADATA_497) => {
  const respond = recordedOwners(coldkeys)
  const sent: { method: string; params: unknown[] }[] = []
  const connector = {
    send: async (_networkId: string, method: string, params: unknown[]) => {
      sent.push({ method, params })
      return respond(params[0] as string[], params[1] as string)
    },
  } as unknown as IChainConnectorDot
  return {
    sent,
    owners: fetchGammaHotkeyOwners({
      connector,
      networkId: "bittensor",
      metadataRpc,
      hotkeys,
      at: AT,
    }),
  }
}

describe("fetchGammaHotkeyOwners", () => {
  it("reads the recorded owners of a lent, an own-linked and an unlinked API key in one request", async () => {
    const { owners, sent } = fetchOwners(
      [LENT_HOTKEY, SINGLE_HOTKEY, "5Cw8VV3Hu78XGCCPm3kAjFPNadwnadgRQiAH5QeYNNnCbTGG"],
      [LENDER, SINGLE, PAUSED]
    )

    expect(await owners).toEqual(
      new Map([
        [LENT_HOTKEY, LENT_HOTKEY_OWNER],
        [SINGLE_HOTKEY, SINGLE],
      ])
    )
    expect(
      sent.map(({ method, params }) => [method, (params[0] as string[]).length, params[1]])
    ).toEqual([["state_queryStorageAt", 3, AT]])
  })

  it("reads nothing without a request when the metadata has no Owner item", async () => {
    const { owners, sent } = fetchOwners(
      [SINGLE_HOTKEY],
      [SINGLE],
      fixtureHex("polkadot-metadata-v15.scale.gz")
    )

    expect(await owners).toBeNull()
    expect(sent).toEqual([])
  })

  it("reads nothing when an owner does not decode to an address", async () => {
    const { owners } = fetchOwners([SINGLE_HOTKEY], [SINGLE], metadataWithU64Owner())

    expect(await owners).toBeNull()
  })
})

describe("recorded spec 497 API key owners", () => {
  const ownershipsOf = async (coldkey: string) => {
    const deposits = await readDeposits(METADATA_497, coldkey, recorded(coldkey))
    const owners = await fetchOwners(
      deposits.map(({ hotkey }) => hotkey),
      [coldkey]
    ).owners
    return [...new Set(deposits.map(({ netuid }) => netuid))].map((netuid) => {
      const balance = toGammaBalance(
        coldkey,
        subGammaTokenId("bittensor", netuid),
        deposits.filter((deposit) => deposit.netuid === netuid),
        owners,
        null
      )
      if (!balance) throw new Error(`expected a balance on ${netuid}`)
      return {
        netuid,
        deposits: getGammaDeposits(balance).map(({ hotkey, ownership }) => ({
          hotkey,
          ownership,
        })),
      }
    })
  }

  it("classifies a deposit on an API key linked to another coldkey as lent", async () => {
    expect(await ownershipsOf(LENDER)).toEqual([
      {
        netuid: 117,
        deposits: [{ hotkey: LENT_HOTKEY, ownership: "lent" }],
      },
    ])
  })

  it("keeps deposits on keys linked to the funder as balance and lends the unlinked ones", async () => {
    expect(await ownershipsOf(PAUSED)).toEqual([
      {
        netuid: 28,
        deposits: [
          { hotkey: "5Cw8VV3Hu78XGCCPm3kAjFPNadwnadgRQiAH5QeYNNnCbTGG", ownership: "lent" },
          { hotkey: "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK", ownership: "balance" },
        ],
      },
      {
        netuid: 53,
        deposits: [
          { hotkey: "5Co2v4ET4pZ4ikB7s5CDDSxjhaGuTf2rUqRhrjt8H8WTTQ1A", ownership: "lent" },
          { hotkey: "5CqaQ34dznCVTdrpcxoiTKcSTbZ87x3oSjJh5G1rTERmcCWK", ownership: "balance" },
        ],
      },
    ])
  })
})

// the operator's finney accounts on subnet 51
const SN51_LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const SN51_BORROWER_A = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const SN51_BORROWER_B = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"

const miniMetadata497 = () => {
  const { data } = getMiniMetadata({
    networkId: "bittensor",
    specVersion: 497,
    metadataRpc: METADATA_497,
  })
  if (!data) throw new Error("expected gamma mini-metadata for spec 497")
  return data
}

/** a chain holding these deposits: answers the batched storage read and `get_gamma_deposit` */
const heldChain = (
  metadataRpc: `0x${string}`,
  deposits: {
    netuid: number
    hotkey: string
    coldkey: string
    balance: bigint
    spendable: bigint
  }[]
) => {
  const { builder } = parseMetadataRpc(metadataRpc)
  const storage = builder.buildStorage("SubtensorModule", "GammaDeposits")
  const call = builder.buildRuntimeCall("GammaRuntimeApi", "get_gamma_deposit")
  const find = (netuid: number, hotkey: string) =>
    deposits.find((d) => d.netuid === netuid && d.hotkey === hotkey)
  const sent: { method: string; params: unknown[] }[] = []
  const connector = {
    send: async (_networkId: string, method: string, params: unknown[]) => {
      sent.push({ method, params })
      if (method === "state_queryStorageAt")
        return [
          {
            block: params[1],
            changes: (params[0] as string[]).map((key) => {
              const [netuid, hotkey] = storage.keys.dec(key) as [number, string]
              const deposit = find(netuid, hotkey)
              return [
                key,
                deposit
                  ? toHex(
                      storage.value.enc({
                        coldkey: deposit.coldkey,
                        balance: deposit.balance,
                        daily_spend_cap: undefined,
                      })
                    )
                  : null,
              ]
            }),
          },
        ]
      if (method === "state_call" && params[0] === "GammaRuntimeApi_get_gamma_deposit") {
        const [netuid, hotkey] = call.args.dec(params[1] as string) as [number, string]
        const deposit = find(netuid, hotkey)
        return toHex(
          call.value.enc(
            deposit && {
              netuid,
              hotkey,
              deposit: {
                coldkey: deposit.coldkey,
                balance: deposit.balance,
                daily_spend_cap: undefined,
              },
              spendable: deposit.spendable,
            }
          )
        )
      }
      throw new Error(`unexpected ${method}`)
    },
  } as unknown as IChainConnectorDot
  return { connector, sent, storage }
}

const SN51_DEPOSITS = [
  {
    netuid: 51,
    hotkey: SN51_LENDER,
    coldkey: SN51_LENDER,
    balance: 204530599n,
    spendable: 204530599n,
  },
  {
    netuid: 51,
    hotkey: SN51_BORROWER_A,
    coldkey: SN51_LENDER,
    balance: 198130878n,
    spendable: 198130878n,
  },
  {
    netuid: 51,
    hotkey: SN51_BORROWER_B,
    coldkey: SN51_LENDER,
    balance: 198302656n,
    spendable: 150000000n,
  },
]

describe("fetchHeldGammaDeposits", () => {
  const fetchHeld = (
    connector: IChainConnectorDot,
    slots: { netuid: number; hotkey: string }[],
    metadataRpc = miniMetadata497()
  ) => fetchHeldGammaDeposits({ connector, networkId: "bittensor", metadataRpc, slots, at: AT })

  it("reads every slot in one storage request and the cap-aware spendable of each borrowed deposit only, with the built mini-metadata", async () => {
    const { connector, sent, storage } = heldChain(METADATA_497, SN51_DEPOSITS)
    const slots = [SN51_LENDER, SN51_BORROWER_A, SN51_BORROWER_B].flatMap((hotkey) =>
      [25, 51].map((netuid) => ({ netuid, hotkey }))
    )

    expect(await fetchHeld(connector, slots)).toEqual([
      {
        netuid: 51,
        hotkey: SN51_BORROWER_A,
        coldkey: SN51_LENDER,
        balance: 198130878n,
        spendable: 198130878n,
        dailySpendCap: null,
      },
      {
        netuid: 51,
        hotkey: SN51_BORROWER_B,
        coldkey: SN51_LENDER,
        balance: 198302656n,
        spendable: 150000000n,
        dailySpendCap: null,
      },
    ])
    expect(
      sent.map(({ method, params }) =>
        method === "state_queryStorageAt"
          ? [method, (params[0] as string[]).length, params[1]]
          : [method, params[0], params[2]]
      )
    ).toEqual([
      ["state_queryStorageAt", 6, AT],
      ["state_call", "GammaRuntimeApi_get_gamma_deposit", AT],
      ["state_call", "GammaRuntimeApi_get_gamma_deposit", AT],
    ])
    expect(sent[0].params[0]).toEqual(
      slots.map(({ netuid, hotkey }) => storage.keys.enc(netuid, hotkey))
    )
  })

  it("makes no runtime call when the slots hold only the account's own deposit or nothing", async () => {
    const { connector, sent } = heldChain(METADATA_497, SN51_DEPOSITS)

    expect(
      await fetchHeld(connector, [
        { netuid: 51, hotkey: SN51_LENDER },
        { netuid: 25, hotkey: SN51_BORROWER_A },
      ])
    ).toEqual([])
    expect(sent.map(({ method }) => method)).toEqual(["state_queryStorageAt"])
  })

  it("makes no runtime call for a borrowed deposit that is empty", async () => {
    const { connector, sent } = heldChain(METADATA_497, [
      { ...SN51_DEPOSITS[1], balance: 0n, spendable: 0n },
    ])

    expect(await fetchHeld(connector, [{ netuid: 51, hotkey: SN51_BORROWER_A }])).toEqual([])
    expect(sent.map(({ method }) => method)).toEqual(["state_queryStorageAt"])
  })

  it("returns null, not an empty list, when the storage read fails", async () => {
    const connector = {
      send: async () => {
        throw new Error("rpc down")
      },
    } as unknown as IChainConnectorDot

    expect(await fetchHeld(connector, [{ netuid: 51, hotkey: SN51_BORROWER_A }])).toBeNull()
  })

  it("skips a slot whose deposit the runtime no longer reports", async () => {
    const { connector } = heldChain(METADATA_497, SN51_DEPOSITS)
    const send = connector.send.bind(connector)
    connector.send = (async (networkId: string, method: string, params: unknown[]) =>
      method === "state_call" ? "0x00" : send(networkId, method, params)) as typeof connector.send

    expect(await fetchHeld(connector, [{ netuid: 51, hotkey: SN51_BORROWER_A }])).toEqual([])
  })

  it("returns null when a runtime call fails", async () => {
    const { connector } = heldChain(METADATA_497, SN51_DEPOSITS)
    const send = connector.send.bind(connector)
    connector.send = (async (networkId: string, method: string, params: unknown[]) => {
      if (method === "state_call") throw new Error("runtime call failed")
      return send(networkId, method, params)
    }) as typeof connector.send

    expect(
      await fetchHeld(connector, [
        { netuid: 51, hotkey: SN51_BORROWER_A },
        { netuid: 51, hotkey: SN51_BORROWER_B },
      ])
    ).toBeNull()
  })
})
