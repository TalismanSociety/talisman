import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import {
  attachErrorCategory,
  classifyError,
  type ErrorCategory,
} from "@common/analytics/errorCategory"
import { encodeMetadataRpc } from "@core/domains/metadata/helpers"
import type { SignerPayloadJSON } from "@core/domains/signing/types"
import { u8aToHex } from "@talismn/util"
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { api } from "@ui/api"
import { reportError } from "@ui/api/errorReporting"
import { track } from "@ui/api/track"
import { TalismanErrorBoundary } from "@ui/components/TalismanErrorBoundary"
import { PayloadMetadataUnavailableError } from "@ui/domains/Sign/hooks/useSubstratePayloadMetadata"
import { type ReactNode, useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SubstrateSignRequest } from "."

const fx = vi.hoisted(() => ({
  token: null as unknown,
  balancesHydrating: null as Promise<void> | null,
  crash: false,
}))

vi.mock("@ui/api", () => ({
  api: {
    subChainMetadata: vi.fn(),
    subSend: vi.fn(() => new Promise(() => {})),
    subSubmit: vi.fn(),
    subSubmitWithBittensorMevShield: vi.fn(),
    approveSign: vi.fn(),
    cancelSignRequest: vi.fn(async () => true),
  },
}))
vi.mock("@ui/api/errorReporting", () => ({ reportError: vi.fn(async () => null) }))
vi.mock("@ui/api/track", () => ({ track: vi.fn(), trackFlowEvent: vi.fn() }))
vi.mock("@ui/state/requests", () => ({ useRequest: () => SIGNING_REQUEST }))
vi.mock("@ui/state/balances", () => ({
  useBalancesHydrate: () => {
    if (fx.balancesHydrating) throw fx.balancesHydrating
  },
}))
vi.mock("@ui/state/chaindata", () => ({
  useNetworkByGenesisHash: () => POLKADOT,
  useToken: () => fx.token,
}))
vi.mock("@ui/apps/popup/Layout/PopupLayout", () => {
  const Slot = ({ children, right }: { children?: ReactNode; right?: ReactNode }) => (
    <div>
      {children}
      {right}
    </div>
  )
  return { PopupLayout: Slot, PopupHeader: Slot, PopupContent: Slot, PopupFooter: Slot }
})
vi.mock("@ui/components/AppPill", () => ({
  AppPill: ({ url }: { url?: string }) => <span>{url}</span>,
}))
vi.mock("../SignNetworkLogo", () => ({
  SignNetworkLogo: ({ network }: { network?: { name: string } | null }) => (
    <span>{network?.name}</span>
  ),
}))
vi.mock("../SignPopupShimmer", () => ({ SignPopupShimmer: () => <div data-testid="shimmer" /> }))
vi.mock("./Transaction", async () => {
  const { usePolkadotSigningRequest } = await import("@ui/domains/Sign/SignRequestContext")
  const { useSubstratePayloadMetadata } = await import(
    "@ui/domains/Sign/hooks/useSubstratePayloadMetadata"
  )

  const VaultQr = ({ payload }: { payload: SignerPayloadJSON }) => {
    const { data } = useSubstratePayloadMetadata(payload)
    return data ? <div>Vault QR</div> : null
  }

  return {
    PolkadotSignTransactionRequest: () => {
      const { payload } = usePolkadotSigningRequest()
      const [showQr, setShowQr] = useState(false)
      if (fx.crash) throw new TypeError("unrelated render bug")
      return (
        <>
          <button type="button">Approve</button>
          <button type="button" onClick={() => setShowQr(true)}>
            Show QR
          </button>
          {showQr && <VaultQr payload={payload as SignerPayloadJSON} />}
        </>
      )
    },
  }
})

const fixturesDir = path.resolve(__dirname, "../../../../../../../tests/fixtures")
const PAYLOAD = (
  JSON.parse(readFileSync(path.join(fixturesDir, "pjs-signing-parity.json"), "utf8")) as {
    name: string
    payload: SignerPayloadJSON
  }[]
).find((fixture) => fixture.name === "polkadot ed25519 mortal")?.payload as SignerPayloadJSON

const METADATA_DEF = {
  genesisHash: PAYLOAD.genesisHash,
  chain: "Polkadot",
  specVersion: parseInt(PAYLOAD.specVersion, 16),
  metadataRpc: encodeMetadataRpc(
    u8aToHex(
      Uint8Array.from(
        gunzipSync(readFileSync(path.join(fixturesDir, "polkadot-metadata-v15.scale.gz")))
      )
    )
  ),
}

const POLKADOT = {
  id: "polkadot",
  name: "Polkadot",
  platform: "polkadot",
  genesisHash: PAYLOAD.genesisHash,
  hasCheckMetadataHash: false,
  specName: "polkadot",
  prefix: 0,
  nativeTokenId: "polkadot:substrate-native",
}

const DOT = { id: "polkadot:substrate-native", symbol: "DOT", decimals: 10 }

const SIGNING_REQUEST = {
  id: "substrate-sign.1",
  type: "substrate-sign",
  url: "https://app.example.com",
  account: { type: "keypair", address: PAYLOAD.address },
  request: { payload: PAYLOAD },
}

const CRASH_SCREEN = "Sorry, an error occurred in Talisman"
const UNAVAILABLE = "Couldn't load Polkadot metadata"
const RUNTIME_MISMATCH = "This transaction is for another version of Polkadot"
const INVALID = "Couldn't prepare this transaction"
const EXPECTED_VERSION = "Expected network version"
const CURRENT_VERSION = "Current network version"

const versionRow = (label: string) => screen.getByText(label).parentElement?.textContent

const backgroundError = (category: ErrorCategory) =>
  attachErrorCategory(new Error("from the background"), category)

const renderSignRequest = () => {
  const queryClient = new QueryClient()
  render(
    <TalismanErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SubstrateSignRequest />
      </QueryClientProvider>
    </TalismanErrorBoundary>
  )
  return queryClient
}

beforeEach(() => {
  fx.token = DOT
  fx.balancesHydrating = null
  fx.crash = false
  vi.mocked(api.subChainMetadata).mockReturnValue(new Promise(() => {}))
  vi.mocked(api.subSend).mockReturnValue(new Promise(() => {}))
  vi.spyOn(window, "close").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  onlineManager.setOnline(true)
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe("SubstrateSignRequest, transaction payload", () => {
  it("shows the shimmer, and no Approve, while the payload metadata loads", async () => {
    renderSignRequest()

    expect(await screen.findByTestId("shimmer")).toBeDefined()
    expect(screen.queryByText("Approve")).toBeNull()
  })

  it("shows the transaction once the payload metadata loads", async () => {
    vi.mocked(api.subChainMetadata).mockResolvedValue(METADATA_DEF as never)
    renderSignRequest()

    expect(await screen.findByText("Approve")).toBeDefined()
    expect(api.subChainMetadata).toHaveBeenCalledExactlyOnceWith(
      PAYLOAD.genesisHash,
      METADATA_DEF.specVersion
    )
  })

  it("shows the transaction when there is no metadata to load", async () => {
    fx.token = null
    renderSignRequest()

    expect(await screen.findByText("Approve")).toBeDefined()
    expect(api.subChainMetadata).not.toHaveBeenCalled()
  })

  it.each<[ErrorCategory, string]>([
    ["timeout", UNAVAILABLE],
    ["rpc", UNAVAILABLE],
    ["unsupported", UNAVAILABLE],
    ["storage", UNAVAILABLE],
    ["unknown", UNAVAILABLE],
    ["runtime_mismatch", RUNTIME_MISMATCH],
  ])(
    "explains a %s failure to load the payload metadata and offers to try again",
    async (category, title) => {
      vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError(category))
      renderSignRequest()

      expect(await screen.findByText(title)).toBeDefined()
      expect(screen.getByText("Try again")).toBeDefined()
      expect(screen.getByText(SIGNING_REQUEST.url)).toBeDefined()
      expect(screen.queryByText("Approve")).toBeNull()
      expect(screen.queryByText(CRASH_SCREEN)).toBeNull()
      expect(screen.queryByText(EXPECTED_VERSION) !== null).toBe(title === RUNTIME_MISMATCH)
      expect(reportError).not.toHaveBeenCalled()
      expect(track).toHaveBeenCalledExactlyOnceWith("error_shown", {
        surface: "screen",
        error_category: category,
      })
    }
  )

  it("shows the expected and current network versions on a runtime mismatch", async () => {
    vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError("runtime_mismatch"))
    vi.mocked(api.subSend).mockResolvedValue({ specVersion: 2_006_000 })
    renderSignRequest()

    await screen.findByText("2006000")
    expect(versionRow(EXPECTED_VERSION)).toBe(`${EXPECTED_VERSION}${METADATA_DEF.specVersion}`)
    expect(versionRow(CURRENT_VERSION)).toBe(`${CURRENT_VERSION}2006000`)
    expect(api.subSend).toHaveBeenCalledExactlyOnceWith("polkadot", "state_getRuntimeVersion", [])
  })

  it("reads the current network version again when a retry still mismatches", async () => {
    vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError("runtime_mismatch"))
    vi.mocked(api.subSend)
      .mockResolvedValueOnce({ specVersion: 2_006_000 })
      .mockResolvedValueOnce({ specVersion: 2_007_000 })
    renderSignRequest()
    await screen.findByText("2006000")

    fireEvent.click(screen.getByRole("button", { name: "Try again" }))

    await screen.findByText("2007000")
    expect(api.subChainMetadata).toHaveBeenCalledTimes(2)
    expect(api.subSend).toHaveBeenCalledTimes(2)
  })

  it("shows the current network version as unknown when it can't be read", async () => {
    vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError("runtime_mismatch"))
    vi.mocked(api.subSend).mockRejectedValue(new Error("rpc down"))
    renderSignRequest()

    await screen.findByText("Unknown")
    expect(versionRow(CURRENT_VERSION)).toBe(`${CURRENT_VERSION}Unknown`)
    expect(versionRow(EXPECTED_VERSION)).toBe(`${EXPECTED_VERSION}${METADATA_DEF.specVersion}`)
  })

  it("rejects the request and closes the window on Cancel after a failure", async () => {
    vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError("timeout"))
    renderSignRequest()

    fireEvent.click(await screen.findByText("Cancel"))

    await vi.waitFor(() => expect(window.close).toHaveBeenCalled())
    expect(api.cancelSignRequest).toHaveBeenCalledExactlyOnceWith(SIGNING_REQUEST.id)
  })

  it("keeps the explanation and Cancel while it tries again, then shows the transaction", async () => {
    const retry = Promise.withResolvers<typeof METADATA_DEF>()
    vi.mocked(api.subChainMetadata)
      .mockRejectedValueOnce(backgroundError("timeout"))
      .mockReturnValueOnce(retry.promise as never)
    renderSignRequest()

    fireEvent.click(await screen.findByText("Try again"))

    await vi.waitFor(() => expect(api.subChainMetadata).toHaveBeenCalledTimes(2))
    expect(screen.getByText(UNAVAILABLE)).toBeDefined()
    expect(screen.getByRole("button", { name: /Try again/ })).toHaveProperty("disabled", true)
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", false)
    expect(screen.queryByTestId("shimmer")).toBeNull()

    await act(async () => retry.resolve(METADATA_DEF))

    expect(await screen.findByText("Approve")).toBeDefined()
    expect(api.subChainMetadata).toHaveBeenCalledTimes(2)
  })

  it("shows Try again as processing while a retry waits to come back online", async () => {
    vi.mocked(api.subChainMetadata)
      .mockRejectedValueOnce(backgroundError("timeout"))
      .mockResolvedValueOnce(METADATA_DEF as never)
    renderSignRequest()
    const tryAgain = await screen.findByRole("button", { name: "Try again" })

    onlineManager.setOnline(false)
    fireEvent.click(tryAgain)

    await vi.waitFor(() => expect(tryAgain).toHaveProperty("disabled", true))
    expect(tryAgain.querySelector("svg")).not.toBeNull()
    expect(screen.getByText(UNAVAILABLE)).toBeDefined()
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", false)
    expect(api.subChainMetadata).toHaveBeenCalledOnce()

    act(() => onlineManager.setOnline(true))

    expect(await screen.findByText("Approve")).toBeDefined()
    expect(api.subChainMetadata).toHaveBeenCalledTimes(2)
  })

  it("reports each failed attempt once, with its own category", async () => {
    const retry = Promise.withResolvers<never>()
    vi.mocked(api.subChainMetadata)
      .mockRejectedValueOnce(backgroundError("timeout"))
      .mockReturnValueOnce(retry.promise)
      .mockRejectedValueOnce(backgroundError("runtime_mismatch"))
    renderSignRequest()
    const tryAgain = await screen.findByRole("button", { name: "Try again" })

    fireEvent.click(tryAgain)
    await vi.waitFor(() => expect(tryAgain).toHaveProperty("disabled", true))
    expect(track).toHaveBeenCalledOnce()

    await act(async () => retry.reject(backgroundError("timeout")))
    await vi.waitFor(() => expect(tryAgain).toHaveProperty("disabled", false))
    fireEvent.click(tryAgain)

    expect(await screen.findByText(RUNTIME_MISMATCH)).toBeDefined()
    expect(vi.mocked(track).mock.calls).toEqual([
      ["error_shown", { surface: "screen", error_category: "timeout" }],
      ["error_shown", { surface: "screen", error_category: "timeout" }],
      ["error_shown", { surface: "screen", error_category: "runtime_mismatch" }],
    ])
  })

  it("shows the Cancel-only screen for metadata that does not decode", async () => {
    vi.mocked(api.subChainMetadata).mockResolvedValue({
      ...METADATA_DEF,
      metadataRpc: encodeMetadataRpc("0x0011"),
    } as never)
    renderSignRequest()

    expect(await screen.findByText(INVALID)).toBeDefined()
    expect(screen.queryByText("Try again")).toBeNull()
    expect(screen.queryByTestId("shimmer")).toBeNull()
    expect(reportError).toHaveBeenCalledExactlyOnceWith(null, { networkId: "polkadot" })
  })

  it("reports a failure to prepare metadata the background returned, with Cancel only", async () => {
    vi.mocked(api.subChainMetadata).mockResolvedValue({
      ...METADATA_DEF,
      metadataRpc: undefined,
    } as never)
    renderSignRequest()

    expect(await screen.findByText(INVALID)).toBeDefined()
    expect(screen.getByText("Cancel")).toBeDefined()
    expect(screen.queryByText("Try again")).toBeNull()
    expect(screen.queryByText(CRASH_SCREEN)).toBeNull()
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
      networkId: "polkadot",
    })
  })

  it.each(["", "0x", "0xinvalid"])(
    "fails without asking the background when the spec version is %j",
    async (specVersion) => {
      const built = PAYLOAD.specVersion
      PAYLOAD.specVersion = specVersion as never
      vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError("runtime_mismatch"))
      try {
        renderSignRequest()

        expect(await screen.findByText(INVALID)).toBeDefined()
        expect(screen.queryByText("Try again")).toBeNull()
        expect(api.subChainMetadata).not.toHaveBeenCalled()
        expect(reportError).not.toHaveBeenCalled()
      } finally {
        PAYLOAD.specVersion = built
      }
    }
  )

  it.each(["001e9038", "0x1e9038", "0x00000000001e9038"])(
    "still loads metadata when the spec version is written %j",
    async (specVersion) => {
      const built = PAYLOAD.specVersion
      PAYLOAD.specVersion = specVersion as never
      vi.mocked(api.subChainMetadata).mockResolvedValue(METADATA_DEF as never)
      try {
        renderSignRequest()

        expect(await screen.findByText("Approve")).toBeDefined()
        expect(api.subChainMetadata).toHaveBeenCalledExactlyOnceWith(
          PAYLOAD.genesisHash,
          METADATA_DEF.specVersion
        )
      } finally {
        PAYLOAD.specVersion = built
      }
    }
  )

  it("still shows the crash screen for an unrelated render bug", async () => {
    fx.crash = true
    vi.mocked(api.subChainMetadata).mockResolvedValue(METADATA_DEF as never)
    renderSignRequest()

    expect(await screen.findByText(CRASH_SCREEN)).toBeDefined()
    expect(vi.mocked(reportError).mock.calls[0]?.[0]).toBeInstanceOf(TypeError)
  })

  it("loads the payload metadata once for a Vault QR shown later", async () => {
    vi.mocked(api.subChainMetadata).mockResolvedValue(METADATA_DEF as never)
    renderSignRequest()

    fireEvent.click(await screen.findByText("Show QR"))

    expect(await screen.findByText("Vault QR")).toBeDefined()
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(api.subChainMetadata).toHaveBeenCalledOnce()
  })

  it("loads the payload metadata once when the transaction mounts after balances hydrate", async () => {
    const balances = Promise.withResolvers<void>()
    fx.balancesHydrating = balances.promise.then(() => {
      fx.balancesHydrating = null
    })
    vi.mocked(api.subChainMetadata).mockResolvedValue(METADATA_DEF as never)
    const queryClient = renderSignRequest()

    await vi.waitFor(() => expect(api.subChainMetadata).toHaveBeenCalledOnce())
    await vi.waitFor(() =>
      expect(
        queryClient
          .getQueryCache()
          .find({ queryKey: ["useSubstratePayloadMetadata"], exact: false })?.state.status
      ).toBe("success")
    )
    const loadedAt = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(loadedAt + 60_000)
    await act(async () => balances.resolve())

    expect(await screen.findByText("Approve")).toBeDefined()
    expect(api.subChainMetadata).toHaveBeenCalledOnce()
  })
})

describe("PayloadMetadataUnavailableError", () => {
  it.each<ErrorCategory>(["runtime_mismatch", "timeout", "rpc", "unsupported", "storage"])(
    "keeps the %s cause's message and category",
    (category) => {
      const cause = backgroundError(category)
      const error = new PayloadMetadataUnavailableError(cause)

      expect(String(error)).toBe(String(cause))
      expect(classifyError(error)).toBe(category)
    }
  )

  it("keeps the category of an error the port raised itself", () => {
    const cause = new Error("Port disconnected")

    expect(classifyError(new PayloadMetadataUnavailableError(cause))).toBe(classifyError(cause))
  })
})
