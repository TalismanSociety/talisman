import { act, cleanup, render, screen } from "@testing-library/react"
import { useRef } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useIntersection } from "./useIntersection"

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  observed: Element[] = []
  disconnected = false

  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit
  ) {
    FakeIntersectionObserver.instances.push(this)
  }

  observe(element: Element) {
    this.observed.push(element)
  }

  unobserve() {}

  takeRecords() {
    return []
  }

  disconnect() {
    this.disconnected = true
  }

  intersect(isIntersecting: boolean) {
    act(() => {
      this.callback(
        [{ isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver
      )
    })
  }
}

const Lazy = ({ rootMargin }: { rootMargin: string }) => {
  const ref = useRef<HTMLDivElement>(null)
  const intersection = useIntersection(ref, { root: null, rootMargin })

  return (
    <div ref={ref} data-testid="lazy">
      {intersection === null ? "unknown" : intersection.isIntersecting ? "visible" : "hidden"}
    </div>
  )
}

const lazyText = () => screen.getByTestId("lazy").textContent

const latestObserver = () => FakeIntersectionObserver.instances.at(-1)

describe("useIntersection", () => {
  beforeEach(() => {
    FakeIntersectionObserver.instances = []
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("observes the element with the given options and returns the latest entry", () => {
    render(<Lazy rootMargin="400px" />)

    expect(lazyText()).toBe("unknown")
    expect(FakeIntersectionObserver.instances).toHaveLength(1)
    expect(latestObserver()?.observed).toEqual([screen.getByTestId("lazy")])
    expect(latestObserver()?.options).toEqual({ root: null, rootMargin: "400px" })

    latestObserver()?.intersect(true)
    expect(lazyText()).toBe("visible")

    latestObserver()?.intersect(false)
    expect(lazyText()).toBe("hidden")
  })

  it("keeps its observer when re-rendered with equal options", () => {
    const { rerender } = render(<Lazy rootMargin="400px" />)
    latestObserver()?.intersect(true)

    rerender(<Lazy rootMargin="400px" />)

    expect(FakeIntersectionObserver.instances).toHaveLength(1)
    expect(latestObserver()?.disconnected).toBe(false)
    expect(lazyText()).toBe("visible")
  })

  it("replaces its observer and forgets the entry when the options change", () => {
    const { rerender } = render(<Lazy rootMargin="400px" />)
    const first = latestObserver()
    first?.intersect(true)

    rerender(<Lazy rootMargin="100px" />)

    expect(first?.disconnected).toBe(true)
    expect(FakeIntersectionObserver.instances).toHaveLength(2)
    expect(latestObserver()?.options).toEqual({ root: null, rootMargin: "100px" })
    expect(lazyText()).toBe("unknown")
  })

  it("disconnects after unmount", () => {
    const { unmount } = render(<Lazy rootMargin="400px" />)
    const observer = latestObserver()

    unmount()

    expect(observer?.disconnected).toBe(true)
  })
})
