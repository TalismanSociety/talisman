import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { useRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useHoverDirty } from "./useHoverDirty"

const Hoverable = () => {
  const ref = useRef<HTMLDivElement>(null)
  const isHovered = useHoverDirty(ref)

  return (
    <div ref={ref} data-testid="hoverable">
      <span>{isHovered ? "hovered" : "idle"}</span>
    </div>
  )
}

describe("useHoverDirty", () => {
  afterEach(cleanup)

  it("is true between mouseover and mouseout", () => {
    render(<Hoverable />)
    const hoverable = screen.getByTestId("hoverable")
    expect(hoverable.textContent).toBe("idle")

    fireEvent.mouseOver(hoverable)
    expect(hoverable.textContent).toBe("hovered")

    fireEvent.mouseOut(hoverable)
    expect(hoverable.textContent).toBe("idle")
  })

  it("follows events that bubble up from children", () => {
    render(<Hoverable />)
    const hoverable = screen.getByTestId("hoverable")
    const child = hoverable.querySelector("span") as HTMLSpanElement

    fireEvent.mouseOver(child)
    expect(hoverable.textContent).toBe("hovered")

    fireEvent.mouseOut(child)
    expect(hoverable.textContent).toBe("idle")
  })

  it("removes on unmount every listener it added", () => {
    const element = document.createElement("div")
    const added = vi.spyOn(element, "addEventListener")
    const removed = vi.spyOn(element, "removeEventListener")
    const { unmount } = renderHook(() => useHoverDirty({ current: element }))

    unmount()

    expect(added).toHaveBeenCalledTimes(2)
    expect(removed.mock.calls).toEqual(added.mock.calls)
  })
})
