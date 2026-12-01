import { createGandalfFetch } from "@common/createGandalfFetch"
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest"

import { fetchSimpleswapStatus } from "../status"

let fetchSpy: Mock<typeof fetch>

const env = {
  fetch: vi.fn<typeof fetch>(),
  proxyFetch: createGandalfFetch(async () => "jwt-background"),
  getSwapsConfig: vi.fn(),
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

beforeEach(() => {
  env.fetch.mockReset()
  env.getSwapsConfig.mockReset()
  fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ status: "exchanging" }))
  vi.stubGlobal("fetch", fetchSpy)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("fetchSimpleswapStatus", () => {
  it("reads the exchange from Talisman's SimpleSwap proxy with the Gandalf token", async () => {
    expect(await fetchSimpleswapStatus("exchange-1", env)).toBe("exchanging")

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [input, init] = fetchSpy.mock.calls[0]
    const url = new URL(String(input))
    expect(`${url.origin}${url.pathname}`).toBe("https://simpleswap.talisman.xyz/get_exchange")
    expect([...url.searchParams]).toEqual([["id", "exchange-1"]])
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer jwt-background")
    expect(env.fetch).not.toHaveBeenCalled()
    expect(env.getSwapsConfig).not.toHaveBeenCalled()
  })

  it("throws on an error response", async () => {
    fetchSpy.mockResolvedValue(jsonResponse({ error: "unauthorized" }, 401))

    await expect(fetchSimpleswapStatus("exchange-1", env)).rejects.toThrow(
      "SimpleSwap API error: 401"
    )
  })
})
