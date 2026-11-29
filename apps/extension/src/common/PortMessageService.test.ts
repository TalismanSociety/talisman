import { classifyError } from "@common/analytics/errorCategory"
import { beforeEach, describe, expect, it, vi } from "vitest"

import PortMessageService from "./PortMessageService"

const rejectionOf = (data: Record<string, unknown>) => {
  const service = new PortMessageService()
  return new Promise<unknown>((resolve) => {
    service.handlers["1"] = { message: "pri(app.checkPassword)", resolve, reject: resolve }
    service.handleResponse({ id: "1", ...data } as never)
  })
}

const connect = vi.mocked(chrome.runtime.connect)
const openedPorts = () => connect.mock.results.map((result) => result.value as chrome.runtime.Port)
const postedTo = (port: chrome.runtime.Port) =>
  vi
    .mocked(port.postMessage)
    .mock.calls.map(([message]) => message as { id: string; message: string })
const postsOf = (message: string) =>
  openedPorts()
    .flatMap(postedTo)
    .filter((posted) => posted.message === message)
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const restartBackground = async () => {
  openedPorts().at(-1)?.disconnect()
  await settle()
}

describe("PortMessageService", () => {
  it("keeps the background's verdict on the rebuilt error, with the message unchanged", async () => {
    const error = await rejectionOf({ error: "Something odd", errorCategory: "nonce_conflict" })

    expect(error).toEqual(new Error("Something odd"))
    expect(classifyError(error)).toBe("nonce_conflict")
  })

  it("ignores a category it does not know", async () => {
    const error = await rejectionOf({ error: "Something odd", errorCategory: "made_up" })

    expect(classifyError(error)).toBe("unknown")
  })
})

describe("PortMessageService when the background restarts", () => {
  beforeEach(() => {
    connect.mockClear()
  })

  it("keeps a subscription's updates coming on the new connection", async () => {
    const service = new PortMessageService()
    const subscriber = vi.fn()
    service.subscribe("pri(accounts.subscribe)", null, subscriber)
    await settle()
    const [subscription] = postedTo(openedPorts()[0])

    await restartBackground()
    service.handleResponse({ id: subscription.id, subscription: ["after restart"] } as never)

    expect(openedPorts()).toHaveLength(2)
    expect(postedTo(openedPorts()[1])).toEqual([subscription])
    expect(subscriber).toHaveBeenCalledWith(["after restart"])
  })

  it("resumes every subscription on a single new connection", async () => {
    const service = new PortMessageService()
    service.subscribe("pri(accounts.subscribe)", null, vi.fn())
    service.subscribe("pri(balances.subscribe)", null, vi.fn())
    service.subscribe("pri(sites.subscribe)", null, vi.fn())
    await settle()

    await restartBackground()

    expect(openedPorts()).toHaveLength(2)
    expect(postedTo(openedPorts()[1]).map(({ message }) => message)).toEqual([
      "pri(accounts.subscribe)",
      "pri(balances.subscribe)",
      "pri(sites.subscribe)",
    ])
  })

  it("does not resume a subscription the page already closed", async () => {
    const service = new PortMessageService()
    const unsubscribe = service.subscribe("pri(accounts.subscribe)", null, vi.fn())
    await settle()

    unsubscribe()
    await restartBackground()

    expect(postsOf("pri(accounts.subscribe)")).toHaveLength(1)
  })

  it("does not repeat a password change that was running", async () => {
    const service = new PortMessageService()
    service.subscribe(
      "pri(app.changePassword.subscribe)",
      { currentPw: "old", newPw: "new", newPwConfirm: "new" },
      vi.fn(),
      { resume: false }
    )
    await settle()

    await restartBackground()

    expect(postsOf("pri(app.changePassword.subscribe)")).toHaveLength(1)
  })

  it("fails a pending request as a lost connection to the background", async () => {
    const service = new PortMessageService()
    const failure = service.sendMessage("pri(keepalive)").catch((cause: unknown) => cause)
    await settle()

    await restartBackground()

    const error = await failure
    expect(classifyError(error)).toBe("background_disconnected")
  })
})
