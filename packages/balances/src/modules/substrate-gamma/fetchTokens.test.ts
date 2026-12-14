import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { getStorageKeyPrefix, parseMetadataRpc, toHex } from "@talismn/scale"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fetchRuntimeCallResult } from "../shared"
import { fixtureHex } from "./__fixtures__"
import { fetchTokens } from "./fetchTokens"
import { getMiniMetadata } from "./getMiniMetadata"

vi.mock("../shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shared")>()),
  fetchRuntimeCallResult: vi.fn(),
}))

const AT = "0x1234"
const HOTKEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"

const miniMetadata = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 498,
  metadataRpc: fixtureHex("metadata-498.scale.gz"),
})
const { builder } = parseMetadataRpc(miniMetadata.data!)
const enabled = builder.buildStorage("SubtensorModule", "SubnetGammaEnabled")
const deposits = builder.buildStorage("SubtensorModule", "GammaDeposits")
const held = builder.buildStorage("SubtensorModule", "GammaBalances")

const ENABLED_PREFIX = getStorageKeyPrefix("SubtensorModule", "SubnetGammaEnabled")
const DEPOSITS_PREFIX = getStorageKeyPrefix("SubtensorModule", "GammaDeposits")
const HELD_PREFIX = getStorageKeyPrefix("SubtensorModule", "GammaBalances")

const stubConnector = (heldKeys: string[] = []) => {
  const sent: { method: string; params: unknown[] }[] = []
  const enabledKeys = [enabled.keys.enc(25), enabled.keys.enc(30)]
  const values: Record<string, string> = {
    [enabledKeys[0]]: toHex(enabled.value.enc(true)),
    [enabledKeys[1]]: toHex(enabled.value.enc(false)),
  }
  const connector = {
    send: async (_networkId: string, method: string, params: unknown[]) => {
      sent.push({ method, params })
      if (method === "chain_getBlockHash") return AT
      if (method === "state_getKeysPaged" && params[0] === ENABLED_PREFIX) return enabledKeys
      if (method === "state_getKeysPaged" && params[0] === DEPOSITS_PREFIX)
        return [deposits.keys.enc(25, HOTKEY), deposits.keys.enc(51, HOTKEY)]
      if (method === "state_getKeysPaged" && params[0] === HELD_PREFIX) return heldKeys
      if (method === "state_queryStorageAt")
        return [
          {
            block: AT,
            changes: (params[0] as string[]).map((key) => [key, values[key] ?? null]),
          },
        ]
      throw new Error(`unexpected ${method}`)
    },
  } as unknown as IChainConnectorDot
  return { connector, sent }
}

describe("substrate-gamma fetchTokens", () => {
  beforeEach(() => {
    vi.mocked(fetchRuntimeCallResult).mockClear()
  })

  it("keeps a subnet with held credits after minting stops and its last deposit closes", async () => {
    vi.mocked(fetchRuntimeCallResult).mockResolvedValue([])
    const { connector } = stubConnector([held.keys.enc(30, HOTKEY), held.keys.enc(51, HOTKEY)])

    const tokens = await fetchTokens({
      networkId: "bittensor",
      connector,
      miniMetadata,
      tokens: [],
      cache: {},
    })

    expect(tokens.map(({ netuid }) => netuid)).toEqual([25, 30, 51])
  })

  it("reads enabled subnets, deposits, held credits and identities at the same block", async () => {
    vi.mocked(fetchRuntimeCallResult).mockResolvedValue([
      {
        netuid: 25,
        token_symbol: [...new TextEncoder().encode("ש")],
        subnet_identity: { subnet_name: new TextEncoder().encode("Mainframe") },
      },
      {
        netuid: 30,
        token_symbol: [...new TextEncoder().encode("ϟ")],
        subnet_identity: { subnet_name: new TextEncoder().encode("Bettensor") },
      },
      null,
      { netuid: 51, token_symbol: [...new TextEncoder().encode("ه")], subnet_identity: undefined },
    ])
    const { connector, sent } = stubConnector()

    const tokens = await fetchTokens({
      networkId: "bittensor",
      connector,
      miniMetadata,
      tokens: [{ netuid: 25, logo: "https://example.com/sn25.svg" }],
      cache: {},
    })

    expect(tokens).toEqual([
      {
        id: "bittensor:substrate-gamma:25",
        type: "substrate-gamma",
        platform: "polkadot",
        networkId: "bittensor",
        netuid: 25,
        isDefault: true,
        symbol: "שSN25",
        decimals: 9,
        name: "SN25 Mainframe credits",
        subnetName: "Mainframe",
        subnetSymbol: "ש",
        isTransferable: false,
        logo: "https://example.com/sn25.svg",
      },
      {
        id: "bittensor:substrate-gamma:51",
        type: "substrate-gamma",
        platform: "polkadot",
        networkId: "bittensor",
        netuid: 51,
        isDefault: true,
        symbol: "هSN51",
        decimals: 9,
        name: "SN51 credits",
        subnetSymbol: "ه",
        isTransferable: false,
      },
    ])
    expect(sent.map(({ method, params }) => [method, ...params])).toEqual([
      ["chain_getBlockHash"],
      ["state_getKeysPaged", ENABLED_PREFIX, 1000, null, AT],
      ["state_getKeysPaged", DEPOSITS_PREFIX, 1000, null, AT],
      ["state_getKeysPaged", HELD_PREFIX, 1000, null, AT],
      ["state_queryStorageAt", [enabled.keys.enc(25), enabled.keys.enc(30)], AT],
    ])
    expect(vi.mocked(fetchRuntimeCallResult).mock.calls.map((call) => call.slice(3))).toEqual([
      ["SubnetInfoRuntimeApi", "get_all_dynamic_info", [], AT],
    ])
  })
})
