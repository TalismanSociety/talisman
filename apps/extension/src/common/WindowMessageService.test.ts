import { ETH_ERROR_EIP1193_DISCONNECTED } from "@common/EthProviderRpcError"
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest"

import WindowMessageService from "./WindowMessageService"

type Posted = { id: string; message: string; origin: string; request: unknown }

let postMessage: MockInstance<typeof window.postMessage>
const posted = () => postMessage.mock.calls.map(([message]) => message as Posted)
const messagesPosted = () => posted().map(({ message }) => message)

const respond = (service: WindowMessageService, data: Record<string, unknown>) =>
  service.handleResponse(data as never)

describe("WindowMessageService when the background restarts", () => {
  beforeEach(() => {
    postMessage = vi.spyOn(window, "postMessage").mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("rejects a request left pending as an EIP-1193 disconnect", async () => {
    const service = new WindowMessageService()
    const pending = service
      .sendMessage("pub(eth.request)", { method: "personal_sign", params: [] })
      .catch((error: unknown) => error)

    service.handleDisconnect()

    expect(await pending).toMatchObject({ code: ETH_ERROR_EIP1193_DISCONNECTED })
  })

  it("still answers a request that reached the restarted background", async () => {
    const service = new WindowMessageService()
    const switching = service.sendMessage("pub(eth.request)", {
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x2105" }],
    })
    const [request] = posted()

    service.handleDisconnect([])
    respond(service, { id: request.id, response: null })

    expect(await switching).toBeNull()
  })

  it("rejects only the requests lost with the connection", async () => {
    const service = new WindowMessageService()
    const lost = service
      .sendMessage("pub(eth.request)", { method: "personal_sign", params: [] })
      .catch((error: unknown) => error)
    const forwarded = service.sendMessage("pub(eth.request)", { method: "eth_chainId" })
    const [lostRequest, forwardedRequest] = posted()

    service.handleDisconnect([lostRequest.id])
    respond(service, { id: forwardedRequest.id, response: "0x1" })

    expect(await lost).toMatchObject({ code: ETH_ERROR_EIP1193_DISCONNECTED })
    expect(await forwarded).toBe("0x1")
  })

  it("resumes a subscription under a new id ahead of the page's next request", async () => {
    const service = new WindowMessageService()
    const subscriber = vi.fn()
    service.sendMessage("pub(eth.subscribe)", null, subscriber)
    const [subscription] = posted()
    respond(service, { id: subscription.id, response: true })

    service.handleDisconnect()
    service.sendMessage("pub(eth.request)", { method: "eth_chainId" })
    const [, resumed, request] = posted()
    respond(service, { id: resumed.id, subscription: { type: "chainChanged", data: "0x1" } })

    expect(resumed).toEqual({ ...subscription, id: expect.any(String) })
    expect(resumed.id).not.toBe(subscription.id)
    expect(request.message).toBe("pub(eth.request)")
    expect(subscriber).toHaveBeenCalledWith({ type: "chainChanged", data: "0x1" })
  })

  it("waits for the page's next request instead of waking the background itself", () => {
    const service = new WindowMessageService()
    service.sendMessage("pub(accounts.subscribe)", null, vi.fn())

    service.handleDisconnect()

    expect(messagesPosted()).toEqual(["pub(accounts.subscribe)"])
  })

  it("resumes the subscriptions once per restart", () => {
    const service = new WindowMessageService()
    service.sendMessage("pub(accounts.subscribe)", null, vi.fn())
    service.sendMessage("pub(solana.provider.subscribe)", null, vi.fn())

    service.handleDisconnect()
    service.sendMessage("pub(accounts.list)", {})
    service.sendMessage("pub(accounts.list)", {})

    expect(messagesPosted()).toEqual([
      "pub(accounts.subscribe)",
      "pub(solana.provider.subscribe)",
      "pub(accounts.subscribe)",
      "pub(solana.provider.subscribe)",
      "pub(accounts.list)",
      "pub(accounts.list)",
    ])
  })

  it("ends a subscription the background tracks under an id of its own instead of resuming it", async () => {
    const service = new WindowMessageService()
    const pending = service
      .sendMessage(
        "pub(talisman.rpc.byGenesisHash.subscribe)",
        {
          genesisHash: "0x00",
          subscribeMethod: "chain_subscribeNewHeads",
          responseMethod: "chain_newHead",
          params: [],
          timeout: false,
        },
        vi.fn()
      )
      .catch((error: unknown) => error)

    service.handleDisconnect()
    service.sendMessage("pub(accounts.list)", {})

    expect(await pending).toMatchObject({ code: ETH_ERROR_EIP1193_DISCONNECTED })
    expect(messagesPosted()).toEqual([
      "pub(talisman.rpc.byGenesisHash.subscribe)",
      "pub(accounts.list)",
    ])
  })
})
