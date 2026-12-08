import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { useEffectOnce } from "./useEffectOnce"

describe("useEffectOnce", () => {
  it("runs the effect on mount only, and its cleanup on unmount", () => {
    const cleanup = vi.fn()
    const effect = vi.fn(() => cleanup)
    const { rerender, unmount } = renderHook(() => useEffectOnce(effect))

    rerender()
    rerender()
    expect(effect).toHaveBeenCalledOnce()
    expect(cleanup).not.toHaveBeenCalled()

    unmount()
    expect(cleanup).toHaveBeenCalledOnce()
  })
})
