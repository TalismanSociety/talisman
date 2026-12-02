import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { useRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useClickAway } from "./useClickAway"

const Menu = ({ onClickAway }: { onClickAway: (event: Event) => void }) => {
  const ref = useRef<HTMLDivElement>(null)
  useClickAway(ref, onClickAway)

  return (
    <div>
      <div ref={ref}>
        <button type="button">inside</button>
      </div>
      <button type="button">outside</button>
    </div>
  )
}

describe("useClickAway", () => {
  afterEach(cleanup)

  it("calls back on a mousedown or touchstart outside the element", () => {
    const onClickAway = vi.fn()
    render(<Menu onClickAway={onClickAway} />)

    fireEvent.mouseDown(screen.getByText("outside"))
    fireEvent.touchStart(screen.getByText("outside"))

    expect(onClickAway).toHaveBeenCalledTimes(2)
    expect(onClickAway.mock.calls.map(([event]) => event.type)).toEqual(["mousedown", "touchstart"])
  })

  it("ignores events inside the element and clicks", () => {
    const onClickAway = vi.fn()
    render(<Menu onClickAway={onClickAway} />)

    fireEvent.mouseDown(screen.getByText("inside"))
    fireEvent.touchStart(screen.getByText("inside"))
    fireEvent.click(screen.getByText("outside"))

    expect(onClickAway).not.toHaveBeenCalled()
  })

  it("calls the latest callback", () => {
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(<Menu onClickAway={first} />)

    rerender(<Menu onClickAway={latest} />)
    fireEvent.mouseDown(screen.getByText("outside"))

    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledOnce()
  })

  it("stops listening after unmount", () => {
    const onClickAway = vi.fn()
    const ref = { current: document.createElement("div") }
    const { unmount } = renderHook(() => useClickAway(ref, onClickAway))
    fireEvent.mouseDown(document.body)
    expect(onClickAway).toHaveBeenCalledOnce()

    unmount()
    fireEvent.mouseDown(document.body)
    fireEvent.touchStart(document.body)

    expect(onClickAway).toHaveBeenCalledOnce()
  })
})
