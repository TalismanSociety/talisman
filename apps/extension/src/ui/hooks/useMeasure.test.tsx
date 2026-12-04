import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useMeasure } from "./useMeasure"

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  observed: Element[] = []
  disconnected = false

  constructor(readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }

  observe(element: Element) {
    this.observed.push(element)
  }

  unobserve() {}

  disconnect() {
    this.disconnected = true
  }

  resize(contentRect: Partial<DOMRectReadOnly>) {
    act(() => {
      this.callback([{ contentRect } as ResizeObserverEntry], this as unknown as ResizeObserver)
    })
  }
}

const Measured = () => {
  const [ref, rect] = useMeasure<HTMLDivElement>()
  return <div ref={ref}>{JSON.stringify(rect)}</div>
}

const renderedRect = () => JSON.parse(screen.getByText(/width/).textContent ?? "")

const observer = () => FakeResizeObserver.instances.find((o) => o.observed.length > 0)

describe("useMeasure", () => {
  beforeEach(() => {
    FakeResizeObserver.instances = []
    vi.stubGlobal("ResizeObserver", FakeResizeObserver)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("starts at zero and observes the element it is attached to", () => {
    render(<Measured />)

    expect(renderedRect()).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
    })
    expect(observer()?.observed).toEqual([screen.getByText(/width/)])
  })

  it("returns the content rect of each resize", () => {
    render(<Measured />)

    observer()?.resize({
      x: 1,
      y: 2,
      width: 300,
      height: 200,
      top: 2,
      left: 1,
      bottom: 202,
      right: 301,
    })

    expect(renderedRect()).toEqual({
      x: 1,
      y: 2,
      width: 300,
      height: 200,
      top: 2,
      left: 1,
      bottom: 202,
      right: 301,
    })
  })

  it("stops observing after unmount", () => {
    const { unmount } = render(<Measured />)
    const resizeObserver = observer()

    unmount()

    expect(resizeObserver?.disconnected).toBe(true)
  })
})
