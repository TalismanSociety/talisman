import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useDebounce } from "./useDebounce"

describe("useDebounce", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("calls the function once, ms after mount", () => {
    const fn = vi.fn()
    renderHook(() => useDebounce(fn, 250, []))

    vi.advanceTimersByTime(249)
    expect(fn).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledOnce()
  })

  it("restarts the wait when a dependency changes", () => {
    const fn = vi.fn()
    const { rerender } = renderHook(({ value }) => useDebounce(fn, 250, [value]), {
      initialProps: { value: "a" },
    })

    vi.advanceTimersByTime(200)
    rerender({ value: "ab" })
    vi.advanceTimersByTime(200)
    rerender({ value: "abc" })
    vi.advanceTimersByTime(249)
    expect(fn).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenCalledOnce()
  })

  it("keeps waiting when it re-renders with the same dependencies", () => {
    const fn = vi.fn()
    const { rerender } = renderHook(({ value }) => useDebounce(() => fn(), 250, [value]), {
      initialProps: { value: "a" },
    })

    vi.advanceTimersByTime(200)
    rerender({ value: "a" })
    vi.advanceTimersByTime(50)

    expect(fn).toHaveBeenCalledOnce()
  })

  it("calls the latest function", () => {
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = renderHook(({ fn }) => useDebounce(fn, 250, []), {
      initialProps: { fn: first },
    })

    rerender({ fn: latest })
    vi.advanceTimersByTime(250)

    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
  })

  it("does not call the function after unmount", () => {
    const fn = vi.fn()
    const { unmount } = renderHook(() => useDebounce(fn, 250, []))

    unmount()
    vi.advanceTimersByTime(250)

    expect(fn).not.toHaveBeenCalled()
  })
})
