import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { Twox128 } from "@polkadot-api/substrate-bindings"
import { secretFromSeed } from "@scure/sr25519"
import type { DotNetwork } from "@talismn/chaindata-provider"
import { toPjsHex } from "@talismn/sapi"
import { u8aConcat, u8aToHex } from "@talismn/util"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "../../db"
import { chainConnectorDot } from "../../rpcs/chain-connector-dot"
import { chaindataProvider } from "../../rpcs/chaindata"
import type { SignerPayloadJSON } from "../../types/pjsInterop"
import { encodeMetadataRpc } from "../metadata/helpers"
import { getParsedMetadata } from "./signPjsPayload"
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
const METADATA_RPC = `0x${gunzipSync(
  readFileSync(path.join(fixturesDir, "bittensor-testnet-metadata-v15.scale.gz"))
).toString("hex")}` as const
const utf8 = (text: string) => new TextEncoder().encode(text)
const MLDSA_MASTER_ADDRESS = "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d"

describe("signSubstratePayload", () => {
  beforeAll(async () => {
    await db.metadata.put({
      genesisHash: payload.genesisHash,
      chain: "Bittensor Testnet",
      icon: "",
      specVersion: parseInt(payload.specVersion, 16),
      ss58Format: 42,
      tokenDecimals: 9,
      tokenSymbol: "testTAO",
      types: {},
      metadataRpc: encodeMetadataRpc(METADATA_RPC) as `0x${string}`,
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

  describe("rotating quantum-resistant accounts", () => {
    const ROTATING_MASTER = new Uint8Array(32).fill(7)
    const ROTATING_ADDRESS = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
    const PROOF_START = 6
    const GENERATION_OFFSET = PROOF_START + 34
    const storagePrefix = (pallet: string, item: string) =>
      u8aToHex(u8aConcat(Twox128(utf8(pallet)), Twox128(utf8(item))))
    const REGISTRATIONS = storagePrefix("HashedAccounts", "MlDsaAccounts")
    const ENABLED = storagePrefix("AdminUtils", "HashedAccountsEnabled")
    const registrationCodec = getParsedMetadata(METADATA_RPC).builder.buildStorage(
      "HashedAccounts",
      "MlDsaAccounts"
    ).value

    const useChainState = (registeredGeneration: bigint | null, transactionsInPool = 0) => {
      const registration =
        registeredGeneration === null
          ? null
          : u8aToHex(
              registrationCodec.enc({
                descriptor: {
                  version: 2,
                  algorithm: 4,
                  initial_commitment: u8aToHex(new Uint8Array(64).fill(1)),
                },
                generation: registeredGeneration,
                commitment: u8aToHex(new Uint8Array(64).fill(2)),
              })
            )
      vi.mocked(chainConnectorDot.send).mockImplementation(async (_chainId, method, params) => {
        if (method === "chain_getBlockHash") return "0x01"
        if (method === "system_accountNextIndex") return transactionsInPool
        const [key] = params as [string]
        if (key === ENABLED) return "0x01"
        if (key.startsWith(REGISTRATIONS)) return registration
        return null
      })
    }

    const signRotating = (nonce: number, options?: { isShieldedInner?: boolean }) =>
      signSubstratePayload(
        { ...payload, address: ROTATING_ADDRESS, nonce: toPjsHex(nonce, 4) },
        ROTATING_MASTER,
        "bittensor-mldsa65-rotating",
        options
      )

    const signedGeneration = (signed: Uint8Array) =>
      new DataView(signed.buffer, signed.byteOffset + GENERATION_OFFSET, 8).getBigUint64(0, true)

    it("signs with the generation the chain stores", async () => {
      useChainState(3n)

      const { signedTransactionBytes } = await signRotating(0)

      expect(signedGeneration(signedTransactionBytes)).toBe(3n)
    })

    it("refuses an account that is not registered", async () => {
      useChainState(null)

      await expect(signRotating(0)).rejects.toThrow("Register this account on Bittensor first")
    })

    it("refuses a second transaction while one is pending", async () => {
      useChainState(3n)

      await expect(signRotating(1)).rejects.toThrow("previous transaction is confirmed")
    })

    it("refuses a stale payload while another transaction waits in the pool", async () => {
      useChainState(3n, 1)

      await expect(signRotating(0)).rejects.toThrow("previous transaction is confirmed")
    })

    it("signs a MEV Shield inner transaction with the generation after its carrier's", async () => {
      useChainState(3n)

      const { signedTransactionBytes } = await signRotating(1, { isShieldedInner: true })

      expect(signedGeneration(signedTransactionBytes)).toBe(4n)
    })
  })
})
