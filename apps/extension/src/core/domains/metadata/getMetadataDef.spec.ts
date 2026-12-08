import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { classifyError } from "@common/analytics/errorCategory"
import type { DotNetwork } from "@talismn/chaindata-provider"
import { fetchBestMetadata } from "@talismn/sapi"
import { getConstantValueFromMetadata } from "@talismn/scale"
import { type HexString, u8aToHex } from "@talismn/util"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { db } from "../../db"
import { chainConnectorDot } from "../../rpcs/chain-connector-dot"
import { chaindataProvider } from "../../rpcs/chaindata"
import { reportError } from "../analytics/errorReporting"
import { getMetadataDef } from "./getMetadataDef"
import { getRuntimeVersion } from "./getRuntimeVersion"
import { encodeMetadataRpc } from "./helpers"
import { metadataUpdatesStore } from "./metadataUpdates"

vi.mock("../../rpcs/chaindata", () => ({
  chaindataProvider: { getNetworkByGenesisHash: vi.fn(), getNetworkById: vi.fn() },
}))
vi.mock("../../rpcs/chain-connector-dot", () => ({ chainConnectorDot: { send: vi.fn() } }))
vi.mock("@talismn/sapi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@talismn/sapi")>()),
  fetchBestMetadata: vi.fn(),
}))
vi.mock("./getRuntimeVersion", () => ({ getRuntimeVersion: vi.fn() }))
vi.mock("../analytics/errorReporting", () => ({ reportError: vi.fn() }))

const METADATA_RPC = u8aToHex(
  Uint8Array.from(
    gunzipSync(
      readFileSync(
        path.resolve(__dirname, "../../../../tests/fixtures/polkadot-metadata-v15.scale.gz")
      )
    )
  )
)
const SPEC = getConstantValueFromMetadata<{ spec_version: number }>(
  METADATA_RPC,
  "System",
  "Version"
).spec_version

let chainCount = 0
const nextGenesisHash = () => `0x${(++chainCount).toString(16).padStart(64, "0")}` as HexString

let genesisHash: HexString
let knownChain: boolean

const polkadot = () => ({ id: "polkadot", name: "Polkadot", genesisHash }) as DotNetwork

const storeMetadata = (specVersion: number, metadataRpc = encodeMetadataRpc(METADATA_RPC)) =>
  db.metadata.put({
    genesisHash,
    chain: "Polkadot",
    specVersion,
    ss58Format: 0,
    tokenDecimals: 10,
    tokenSymbol: "DOT",
    types: {},
    metadataRpc,
  } as never)

const runtimeAt = (specVersion: number) =>
  vi.mocked(getRuntimeVersion).mockResolvedValue({ specVersion } as never)

const runtimeFails = (error: Error) => vi.mocked(getRuntimeVersion).mockRejectedValue(error)

const rejectionOf = (promise: Promise<unknown>) =>
  promise.then(
    (value) => {
      throw new Error(
        `expected a rejection, resolved spec ${(value as { specVersion?: number } | undefined)?.specVersion}`
      )
    },
    (error: unknown) => error
  )

beforeEach(async () => {
  genesisHash = nextGenesisHash()
  knownChain = true
  await db.metadata.clear()
  vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockImplementation(
    async (hash) => (knownChain && hash === genesisHash ? polkadot() : null) as never
  )
  vi.mocked(chaindataProvider.getNetworkById).mockImplementation(async (id) =>
    knownChain && id === "polkadot" ? polkadot() : null
  )
  vi.mocked(fetchBestMetadata).mockResolvedValue(METADATA_RPC)
  vi.mocked(chainConnectorDot.send).mockImplementation(async (_chainId, method) =>
    method === "system_properties"
      ? { ss58Format: 0, tokenSymbol: "DOT", tokenDecimals: 10 }
      : undefined
  )
  runtimeAt(SPEC)
})

afterEach(() => {
  vi.clearAllMocks()
})

describe("getMetadataDef, for a payload's spec version", () => {
  it("fetches the payload's runtime metadata from the chain and stores it", async () => {
    const def = await getMetadataDef(genesisHash, SPEC)

    expect(def?.specVersion).toBe(SPEC)
    expect((await db.metadata.get(genesisHash))?.specVersion).toBe(SPEC)
    expect(metadataUpdatesStore.get(genesisHash)).toBe(false)
    expect(reportError).not.toHaveBeenCalled()
  })

  it("serves stored metadata for the payload's spec without asking the chain", async () => {
    await storeMetadata(SPEC)
    runtimeFails(new Error("Timeout"))

    expect((await getMetadataDef(genesisHash, SPEC))?.specVersion).toBe(SPEC)
    expect(getRuntimeVersion).not.toHaveBeenCalled()
  })

  it("serves stored metadata for spec 0", async () => {
    await storeMetadata(0)
    runtimeFails(new Error("Timeout"))

    expect((await getMetadataDef(genesisHash, 0))?.specVersion).toBe(0)
  })

  it("rejects a payload built for another runtime, without a report", async () => {
    await storeMetadata(SPEC)

    const error = await rejectionOf(getMetadataDef(genesisHash, SPEC - 1))

    expect(classifyError(error)).toBe("runtime_mismatch")
    expect((error as Error).message).toBe(
      `This transaction was built for runtime ${SPEC - 1} of Polkadot, but the network runs ${SPEC}. Reload and try again.`
    )
    expect(error).toMatchObject({ runtimeSpecVersion: SPEC })
    expect(reportError).not.toHaveBeenCalled()
  })

  it("treats spec 0 as a given spec", async () => {
    await storeMetadata(SPEC)

    const error = await rejectionOf(getMetadataDef(genesisHash, 0))

    expect(classifyError(error)).toBe("runtime_mismatch")
  })

  it("rejects, reported once, when the chain times out and nothing is stored", async () => {
    runtimeFails(new Error("Timeout"))

    const error = await rejectionOf(getMetadataDef(genesisHash, SPEC))

    expect(classifyError(error)).toBe("timeout")
    expect(reportError).toHaveBeenCalledExactlyOnceWith(error, { networkId: "polkadot" })
  })

  it("rejects, rather than serve an older spec, when the chain times out", async () => {
    await storeMetadata(SPEC - 1)
    runtimeFails(new Error("Timeout"))

    const error = await rejectionOf(getMetadataDef(genesisHash, SPEC))

    expect(classifyError(error)).toBe("timeout")
    expect(reportError).toHaveBeenCalledOnce()
    expect(metadataUpdatesStore.get(genesisHash)).toBe(false)
  })

  it("rejects, reported once, when the chain's metadata is for another spec than its runtime", async () => {
    await storeMetadata(SPEC)
    runtimeAt(SPEC + 1)

    const error = await rejectionOf(getMetadataDef(genesisHash, SPEC + 1))

    expect((error as Error).message).toBe(
      `specVersion mismatch: expected ${SPEC + 1}, metadata got ${SPEC}`
    )
    expect(reportError).toHaveBeenCalledOnce()
  })

  it("rejects as unsupported, without a report, when the chain returns no metadata", async () => {
    vi.mocked(chainConnectorDot.send).mockResolvedValue(null)

    const error = await rejectionOf(getMetadataDef(genesisHash, SPEC))

    expect(classifyError(error)).toBe("unsupported")
    expect(reportError).not.toHaveBeenCalled()
    expect(metadataUpdatesStore.get(genesisHash)).toBe(false)
  })

  it("rejects as unsupported, without a report, for an unknown chain whose stored spec differs", async () => {
    knownChain = false
    await storeMetadata(SPEC - 1)

    const error = await rejectionOf(getMetadataDef(genesisHash, SPEC))

    expect(classifyError(error)).toBe("unsupported")
    expect(reportError).not.toHaveBeenCalled()
  })

  it("reports a failed chain lookup once for concurrent callers", async () => {
    const failure = new Error("Database has been closed")
    vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockRejectedValue(failure)

    const results = await Promise.allSettled([
      getMetadataDef(genesisHash, SPEC),
      getMetadataDef(genesisHash, SPEC),
    ])

    expect(results).toEqual([
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ])
    expect(reportError).toHaveBeenCalledOnce()
  })

  it("reports a failed metadata read once", async () => {
    vi.spyOn(db.metadata, "get").mockRejectedValueOnce(
      new Error("Internal error opening backing store")
    )

    await rejectionOf(getMetadataDef(genesisHash, SPEC))

    expect(reportError).toHaveBeenCalledOnce()
  })

  it("reports stored metadata that fails to decode once", async () => {
    await storeMetadata(SPEC - 1, "!!!!")

    await rejectionOf(getMetadataDef(genesisHash, SPEC))

    expect(reportError).toHaveBeenCalledOnce()
  })
})

describe("getMetadataDef, without a spec version", () => {
  it("clears the updating flag when the chain returns no metadata", async () => {
    vi.mocked(chainConnectorDot.send).mockResolvedValue(null)

    expect(await getMetadataDef(genesisHash)).toBeUndefined()
    expect(metadataUpdatesStore.get(genesisHash)).toBe(false)
    expect(reportError).not.toHaveBeenCalled()
  })

  it("falls back to stored metadata when the chain times out, reported once", async () => {
    await storeMetadata(SPEC - 1)
    runtimeFails(new Error("Timeout"))

    expect((await getMetadataDef(genesisHash))?.specVersion).toBe(SPEC - 1)
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "Failed to update metadata" }),
      { networkId: "polkadot" }
    )
    expect(metadataUpdatesStore.get(genesisHash)).toBe(false)
  })

  it("serves stored metadata of an unknown chain, without a report", async () => {
    knownChain = false
    await storeMetadata(SPEC - 1)

    expect((await getMetadataDef(genesisHash))?.specVersion).toBe(SPEC - 1)
    expect(reportError).not.toHaveBeenCalled()
  })

  it("rejects a chain id that names no chain as unsupported, without a report", async () => {
    const error = await rejectionOf(getMetadataDef("not-a-chain"))

    expect(classifyError(error)).toBe("unsupported")
    expect(reportError).not.toHaveBeenCalled()
  })
})
