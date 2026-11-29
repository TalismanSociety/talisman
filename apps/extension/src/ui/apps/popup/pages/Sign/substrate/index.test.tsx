import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { attachErrorCategory, type ErrorCategory } from "@common/analytics/errorCategory"
import { encodeMetadataRpc } from "@core/domains/metadata/helpers"
import type { SignerPayloadJSON } from "@core/domains/signing/types"
import { u8aToHex } from "@talismn/util"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { api } from "@ui/api"
import { reportError } from "@ui/api/errorReporting"
import { TalismanErrorBoundary } from "@ui/components/TalismanErrorBoundary"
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
vi.mock("@ui/hooks/analytics/errorShown", () => ({
  reportErrorShown: () => {},
  useErrorShown: () => {},
}))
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
  vi.spyOn(window, "close").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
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
    [
      "runtime_mismatch",
      "This transaction was built for a different version of Polkadot than the one Talisman sees. Reload the dApp and try again.",
    ],
    [
      "timeout",
      "Talisman couldn't reach Polkadot to load its metadata. Cancel, then send the request again from the dApp.",
    ],
    [
      "rpc",
      "Talisman couldn't reach Polkadot to load its metadata. Cancel, then send the request again from the dApp.",
    ],
    ["unsupported", "Talisman couldn't prepare this transaction for signing."],
  ])(
    "explains a %s failure to load the payload metadata, without a crash or a report",
    async (category, copy) => {
      vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError(category))
      renderSignRequest()

      expect(await screen.findByText(copy)).toBeDefined()
      expect(screen.getByText(SIGNING_REQUEST.url)).toBeDefined()
      expect(screen.getByText("Polkadot")).toBeDefined()
      expect(screen.queryByText("Approve")).toBeNull()
      expect(screen.queryByText(CRASH_SCREEN)).toBeNull()
      expect(reportError).not.toHaveBeenCalled()
    }
  )

  it("rejects the request and closes the window on Cancel after a failure", async () => {
    vi.mocked(api.subChainMetadata).mockRejectedValue(backgroundError("timeout"))
    renderSignRequest()

    fireEvent.click(await screen.findByText("Cancel"))

    await vi.waitFor(() => expect(window.close).toHaveBeenCalled())
    expect(api.cancelSignRequest).toHaveBeenCalledExactlyOnceWith(SIGNING_REQUEST.id)
  })

  it("reports a failure to prepare metadata the background returned", async () => {
    vi.mocked(api.subChainMetadata).mockResolvedValue({
      ...METADATA_DEF,
      metadataRpc: undefined,
    } as never)
    renderSignRequest()

    expect(
      await screen.findByText("Talisman couldn't prepare this transaction for signing.")
    ).toBeDefined()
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

        expect(
          await screen.findByText("Talisman couldn't prepare this transaction for signing.")
        ).toBeDefined()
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
