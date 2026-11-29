import type { LoggedinType } from "@core/domains/app/types"
import { describe, expect, it, vi } from "vitest"

const authStatus = vi.hoisted(() => ({ emit: (_status: LoggedinType) => {} }))

vi.mock("@ui/api", () => ({
  api: {
    authStatusSubscribe: (callback: (status: LoggedinType) => void) => {
      authStatus.emit = callback
      return () => {}
    },
  },
}))
vi.mock("@ui/hooks/analytics/performance", () => ({ tapLoggedIn: () => {} }))

const loggedInAfter = async (statuses: LoggedinType[]) => {
  vi.resetModules()
  const { isLoggedIn$ } = await import("./isLoggedIn")
  const seen: boolean[] = []
  const subscription = isLoggedIn$.subscribe((loggedIn) => seen.push(loggedIn))
  for (const status of statuses) authStatus.emit(status)
  subscription.unsubscribe()
  return seen
}

describe("isLoggedIn$", () => {
  it("stays logged in while a restarted background looks for its session", async () => {
    expect(await loggedInAfter(["TRUE", "UNKNOWN", "TRUE"])).toEqual([true])
  })

  it("reports a lock that happened while the background restarted", async () => {
    expect(await loggedInAfter(["TRUE", "UNKNOWN", "FALSE"])).toEqual([true, false])
  })

  it("reads a page opened against a waking background as logged out until it knows", async () => {
    expect(await loggedInAfter(["UNKNOWN", "TRUE"])).toEqual([false, true])
  })
})
