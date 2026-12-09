import { DndContext, useSensor, useSensors } from "@dnd-kit/core"
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { KeyboardSensor, MouseSensor, TreeDraggable } from "./DragAndDrop"

const AccountsList = ({ onDragStart }: { onDragStart: () => void }) => {
  const sensors = useSensors(useSensor(MouseSensor), useSensor(KeyboardSensor))
  return (
    <DndContext sensors={sensors} onDragStart={onDragStart}>
      <TreeDraggable id="account" parentId="root" index={0}>
        <span>Account</span>
        <div data-no-dnd="true">
          <button type="button">Menu</button>
        </div>
      </TreeDraggable>
    </DndContext>
  )
}

const renderRow = () => {
  const onDragStart = vi.fn()
  render(<AccountsList onDragStart={onDragStart} />)
  const row = screen.getByRole("button", { name: /Account/ })
  return { onDragStart, row }
}

describe("Manage Accounts drag and drop", () => {
  it.each(["Space", "Enter"])("starts a keyboard drag when %s is pressed on a row", (code) => {
    const { onDragStart, row } = renderRow()
    fireEvent.keyDown(row, { code })
    expect(onDragStart).toHaveBeenCalledOnce()
  })

  it.each(["MetaLeft", "ShiftLeft", "Tab", "ArrowDown", "KeyA"])(
    "does not start a drag when %s is pressed on a row",
    (code) => {
      const { onDragStart, row } = renderRow()
      fireEvent.keyDown(row, { code })
      expect(onDragStart).not.toHaveBeenCalled()
    }
  )

  it("does not start a drag when Enter is pressed on the row's menu", () => {
    const { onDragStart } = renderRow()
    fireEvent.keyDown(screen.getByRole("button", { name: "Menu" }), { code: "Enter" })
    expect(onDragStart).not.toHaveBeenCalled()
  })

  it("starts a drag when a row is pressed with the main mouse button", () => {
    const { onDragStart, row } = renderRow()
    fireEvent.mouseDown(row, { button: 0 })
    expect(onDragStart).toHaveBeenCalledOnce()
  })

  it("does not start a drag on a right click", () => {
    const { onDragStart, row } = renderRow()
    fireEvent.mouseDown(row, { button: 2 })
    expect(onDragStart).not.toHaveBeenCalled()
  })

  it("does not start a drag when the row's menu is pressed", () => {
    const { onDragStart } = renderRow()
    fireEvent.mouseDown(screen.getByRole("button", { name: "Menu" }), { button: 0 })
    expect(onDragStart).not.toHaveBeenCalled()
  })
})
