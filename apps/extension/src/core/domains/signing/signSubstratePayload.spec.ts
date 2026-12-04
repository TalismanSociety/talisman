import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { secretFromSeed } from "@scure/sr25519"
import type { DotNetwork } from "@talismn/chaindata-provider"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "../../db"
import { chainConnectorDot } from "../../rpcs/chain-connector-dot"
import { chaindataProvider } from "../../rpcs/chaindata"
import type { SignerPayloadJSON } from "../../types/pjsInterop"
import { encodeMetadataRpc } from "../metadata/helpers"
import { signSubstratePayload } from "./signSubstratePayload"

vi.mock("../../rpcs/chain-connector-dot", () => ({
  chainConnectorDot: { send: vi.fn() },
}))

const fixturesDir = path.resolve(__dirname, "../../../../tests/fixtures")
const { payload } = JSON.parse(
  readFileSync(path.join(fixturesDir, "bittensor-mldsa-transaction.json"), "utf8")
) as { payload: SignerPayloadJSON }

const BITTENSOR_TESTNET = {
  id: "bittensor-testnet",
  genesisHash: payload.genesisHash,
} as DotNetwork
const MLDSA_MASTER = new Uint8Array(32).fill(7)
const MLDSA_MASTER_ADDRESS = "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d"

describe("signSubstratePayload", () => {
  beforeAll(async () => {
    const metadata = gunzipSync(
      readFileSync(path.join(fixturesDir, "bittensor-testnet-metadata-v15.scale.gz"))
    )
    await db.metadata.put({
      genesisHash: payload.genesisHash,
      chain: "Bittensor Testnet",
      icon: "",
      specVersion: parseInt(payload.specVersion, 16),
      ss58Format: 42,
      tokenDecimals: 9,
      tokenSymbol: "testTAO",
      types: {},
      metadataRpc: encodeMetadataRpc(`0x${metadata.toString("hex")}`) as `0x${string}`,
    })
  })

  beforeEach(() => {
    vi.spyOn(chaindataProvider, "getNetworkByGenesisHash").mockResolvedValue(BITTENSOR_TESTNET)
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })

  it.each([
    ["false", "0x00"],
    ["unset", null],
  ])("refuses a quantum-resistant signature when the network flag is %s", async (_, flag) => {
    vi.mocked(chainConnectorDot.send).mockResolvedValue(flag)

    await expect(signSubstratePayload(payload, MLDSA_MASTER, "bittensor-mldsa65")).rejects.toThrow(
      "Quantum-resistant accounts are switched off on this network"
    )
  })

  it("signs for a quantum-resistant account when the network has them switched on", async () => {
    vi.mocked(chainConnectorDot.send).mockResolvedValue("0x01")

    const { signedTransactionBytes } = await signSubstratePayload(
      { ...payload, address: MLDSA_MASTER_ADDRESS },
      MLDSA_MASTER,
      "bittensor-mldsa65"
    )

    expect(signedTransactionBytes.length).toBeGreaterThan(5000)
  })

  it("does not read the flag for a classical account", async () => {
    await signSubstratePayload(payload, secretFromSeed(new Uint8Array(32).fill(1)), "sr25519")

    expect(chainConnectorDot.send).not.toHaveBeenCalled()
  })
})
