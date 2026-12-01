import { classifyError } from "@common/analytics/errorCategory"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import PortMessageService from "./PortMessageService"

const rejectionOf = (data: Record<string, unknown>) => {
  const service = new PortMessageService()
  return new Promise<unknown>((resolve) => {
    service.handlers["1"] = { message: "pri(app.checkPassword)", resolve, reject: resolve }
    service.handleResponse({ id: "1", ...data } as never)
  })
}

const connect = vi.mocked(chrome.runtime.connect)
const openedPorts = () =>
  connect.mock.results
    .filter((result) => result.type === "return")
    .map((result) => result.value as chrome.runtime.Port)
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

  it("keeps the network's runtime version on the rebuilt error", async () => {
    const error = await rejectionOf({ error: "Another runtime", runtimeSpecVersion: 2_006_000 })

    expect(error).toMatchObject({ runtimeSpecVersion: 2_006_000 })
  })

  it("ignores a runtime version that is not a number", async () => {
    const error = await rejectionOf({ error: "Another runtime", runtimeSpecVersion: "2006000" })

    expect(error).not.toHaveProperty("runtimeSpecVersion")
  })
})

describe("PortMessageService when the background restarts", () => {
  beforeEach(() => {
    connect.mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it("keeps a subscription's updates coming on the new connection", async () => {
    const service = new PortMessageService()
    const subscriber = vi.fn()
    service.subscribe("pri(accounts.subscribe)", null, subscriber)
    await settle()
    const [before] = postedTo(openedPorts()[0])

    await restartBackground()
    const [after] = postedTo(openedPorts()[1])
    service.handleResponse({ id: after.id, subscription: ["after restart"] } as never)

    expect(after).toEqual({ ...before, id: expect.any(String) })
    expect(after.id).not.toBe(before.id)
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

  it("resumes subscriptions on the first connection that works after the background stayed unreachable", async () => {
    vi.useFakeTimers()
    const service = new PortMessageService()
    service.subscribe("pri(accounts.subscribe)", null, vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    const wakeup = vi
      .spyOn(chrome.runtime, "sendMessage")
      .mockRejectedValue(new Error("Could not establish connection"))

    openedPorts()[0].disconnect()
    const failure = service.sendMessage("pri(keepalive)").catch((cause: unknown) => cause)
    await vi.advanceTimersByTimeAsync(10_000)
    wakeup.mockResolvedValue({ status: "awake" } as never)
    service.sendMessage("pri(keepalive)").catch(() => {})
    await vi.advanceTimersByTimeAsync(0)

    expect(classifyError(await failure)).toBe("background_disconnected")
    expect(postedTo(openedPorts()[1]).map(({ message }) => message)).toEqual([
      "pri(accounts.subscribe)",
      "pri(keepalive)",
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

  it("does not send a subscription the page closed while reconnecting", async () => {
    const service = new PortMessageService()
    service.subscribe("pri(sites.subscribe)", null, vi.fn())
    await settle()

    openedPorts()[0].disconnect()
    const unsubscribe = service.subscribe("pri(accounts.subscribe)", null, vi.fn())
    unsubscribe()
    await settle()

    expect(postsOf("pri(accounts.subscribe)")).toHaveLength(0)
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

    expect(classifyError(await failure)).toBe("background_disconnected")
  })

  it("fails a request as a lost connection when the page cannot open a port", async () => {
    vi.useFakeTimers()
    vi.spyOn(chrome.runtime, "connect").mockImplementation(() => {
      throw new Error("Extension context invalidated.")
    })
    const service = new PortMessageService()

    const failure = service.sendMessage("pri(keepalive)").catch((cause: unknown) => cause)
    await vi.advanceTimersByTimeAsync(10_000)

    expect(classifyError(await failure)).toBe("background_disconnected")
  })
})
