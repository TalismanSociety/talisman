import { describe, expect, it, vi } from "vitest"

import { isBittensorPqSchemeAvailable } from "."

vi.mock("@talismn/seeded-falcon", () => import("../../../seeded-falcon/src/index.native"))

describe("isBittensorPqSchemeAvailable", () => {
  it("reports Falcon unavailable where the platform cannot run it, ML-DSA-65 still available", () => {
    expect(isBittensorPqSchemeAvailable("ML-DSA-65")).toBe(true)
    expect(isBittensorPqSchemeAvailable("Falcon-512")).toBe(false)
    expect(isBittensorPqSchemeAvailable("Falcon-1024")).toBe(false)
  })
})
