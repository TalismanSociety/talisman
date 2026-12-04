import { type BaseError, HTTPError, SDKError } from "@lifi/sdk"
import { describe, expect, it } from "vitest"

import { isLifiUnreachableError } from "../lifi-api"

const httpError = (status: number) =>
  new SDKError(new HTTPError(new Response(null, { status }), "https://lifi.talisman.xyz/v1", {}))

describe("isLifiUnreachableError", () => {
  it("is true for no response, a rate limit and a server error", () => {
    // the SDK wraps whatever its request threw, a failed fetch's TypeError included
    const noResponse = new TypeError("Failed to fetch") as unknown as BaseError
    expect(isLifiUnreachableError(new SDKError(noResponse))).toBe(true)
    expect(isLifiUnreachableError(httpError(429))).toBe(true)
    expect(isLifiUnreachableError(httpError(500))).toBe(true)
    expect(isLifiUnreachableError(httpError(503))).toBe(true)
  })

  it("is false for a request LI.FI refuses and for errors outside the SDK", () => {
    expect(isLifiUnreachableError(httpError(400))).toBe(false)
    expect(isLifiUnreachableError(httpError(404))).toBe(false)
    expect(isLifiUnreachableError(httpError(422))).toBe(false)
    expect(isLifiUnreachableError(new Error("boom"))).toBe(false)
  })
})
