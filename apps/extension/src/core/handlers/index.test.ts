import { PORT_CONTENT, PORT_EXTENSION } from "@common/constants"
import { waitFor } from "@testing-library/dom"
import { describe, expect, it, vi } from "vitest"

import { RuntimeMismatchError } from "../domains/metadata/runtimeMismatchError"
import talismanHandler from "."
import Extension from "./Extension"
import Tabs from "./Tabs"

const fakePort = (name: string) => ({
  name,
  sender: { url: name === PORT_CONTENT ? "https://app.example.com/" : undefined },
  postMessage: vi.fn(),
  disconnect: vi.fn(),
  onDisconnect: { addListener: vi.fn(), removeListener: vi.fn() },
  onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
})

describe("talismanHandler errors", () => {
  it("posts the classified category beside the message to extension pages", async () => {
    const port = fakePort(PORT_EXTENSION)
    talismanHandler(
      {
        id: "1",
        message: "pri(app.checkPassword)",
        origin: "talisman-extension",
        request: { password: "nope" },
      },
      port as unknown as chrome.runtime.Port
    )

    await waitFor(() => expect(port.postMessage).toHaveBeenCalled())
    expect(port.postMessage).toHaveBeenCalledWith({
      id: "1",
      error: "Unauthorised",
      errorCategory: "wrong_password",
    })
  })

  it("posts dapp pages exactly what they got before: no category", async () => {
    const port = fakePort(PORT_CONTENT)
    talismanHandler(
      { id: "2", message: "pub(nope)", origin: "talisman-page", request: null } as never,
      port as unknown as chrome.runtime.Port
    )

    await waitFor(() => expect(port.postMessage).toHaveBeenCalled())
    expect(port.postMessage.mock.calls[0]?.[0]).not.toHaveProperty("errorCategory")
  })

  it("posts the network's runtime version beside a runtime mismatch to extension pages", async () => {
    vi.spyOn(Extension.prototype, "handle").mockRejectedValueOnce(
      new RuntimeMismatchError("Polkadot", 2_005_000, 2_006_000)
    )
    const port = fakePort(PORT_EXTENSION)
    talismanHandler(
      {
        id: "3",
        message: "pri(substrate.metadata.get)",
        origin: "talisman-extension",
        request: { genesisHash: "0x00", specVersion: 2_005_000 },
      },
      port as unknown as chrome.runtime.Port
    )

    await waitFor(() => expect(port.postMessage).toHaveBeenCalled())
    expect(port.postMessage).toHaveBeenCalledWith({
      id: "3",
      error:
        "This transaction was built for runtime 2005000 of Polkadot, but the network runs 2006000. Reload and try again.",
      errorCategory: "runtime_mismatch",
      runtimeSpecVersion: 2_006_000,
    })
  })

  it("posts dapp pages no runtime version", async () => {
    vi.spyOn(Tabs.prototype, "handle").mockRejectedValueOnce(
      new RuntimeMismatchError("Polkadot", 2_005_000, 2_006_000)
    )
    const port = fakePort(PORT_CONTENT)
    talismanHandler(
      { id: "4", message: "pub(nope)", origin: "talisman-page", request: null } as never,
      port as unknown as chrome.runtime.Port
    )

    await waitFor(() => expect(port.postMessage).toHaveBeenCalled())
    expect(port.postMessage.mock.calls[0]?.[0]).not.toHaveProperty("runtimeSpecVersion")
  })
})
