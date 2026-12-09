import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { type ReactNode, useState } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { settleTransitions } from "../../../tests/settleTransitions"

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "./ContextMenu"
import { Modal } from "./Modal"
import { ModalDialog } from "./ModalDialog"

const getBackdropOf = (content: string) =>
  [...document.body.querySelectorAll<HTMLElement>(".bg-grey-900\\/50")].find(
    (backdrop) => backdrop.nextElementSibling?.textContent === content
  )

describe("Modal backdrop", () => {
  afterEach(cleanup)

  it("blurs the page behind a modal, but not again behind a modal opened inside it", async () => {
    render(
      <Modal analyticsId="outer_modal" isOpen>
        outer
        <Modal analyticsId="inner_modal" isOpen>
          inner
        </Modal>
      </Modal>
    )
    await settleTransitions()

    expect(getBackdropOf("outer")?.classList).toContain("backdrop-blur-xs")
    expect(getBackdropOf("inner")?.classList).not.toContain("backdrop-blur-xs")
  })
})

const TABBABLE = "button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])"

const pressTab = async ({ shift = false } = {}) => {
  const current = document.activeElement ?? document.body
  const direction = shift ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING
  const candidates = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => current.compareDocumentPosition(el) & direction
  )
  const next = shift ? candidates.at(-1) : candidates[0]
  act(() => (next ? next.focus() : (current as HTMLElement).blur()))
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
}

const focusedName = () =>
  document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent

const openWith = async (name: string) => {
  const opener = screen.getByRole("button", { name })
  act(() => opener.focus())
  fireEvent.click(opener)
  await settleTransitions()
  return opener
}

const TrustDialog = ({ children }: { children?: ReactNode }) => {
  const [isOpen, setIsOpen] = useState(false)
  const close = () => setIsOpen(false)

  return (
    <>
      <button type="button">Page behind</button>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open
      </button>
      <Modal analyticsId="test_modal" isOpen={isOpen} onDismiss={close}>
        <ModalDialog title="Trust this site?" onCloseClick={close}>
          {children}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="button">Confirm</button>
        </ModalDialog>
      </Modal>
    </>
  )
}

describe("Modal focus", () => {
  afterEach(cleanup)

  it("moves focus to the dialog itself, so Enter cannot confirm by accident", async () => {
    render(<TrustDialog />)
    await openWith("Open")

    expect(document.activeElement).toBe(screen.getByRole("dialog"))
  })

  it("keeps Tab and Shift+Tab inside the dialog", async () => {
    render(<TrustDialog />)
    await openWith("Open")

    const visited = []
    for (let i = 0; i < 4; i++) {
      await pressTab()
      visited.push(focusedName())
    }
    expect(visited).toEqual(["Close", "Cancel", "Confirm", "Close"])

    await pressTab({ shift: true })
    expect(focusedName()).toBe("Confirm")
  })

  it("hides the page behind from assistive technology while open", async () => {
    render(<TrustDialog />)
    await openWith("Open")

    expect(screen.queryByRole("button", { name: "Page behind" })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await settleTransitions()

    expect(screen.getByRole("button", { name: "Page behind" })).toBeTruthy()
  })

  it("returns focus to the opener on close", async () => {
    render(<TrustDialog />)
    const opener = await openWith("Open")
    expect(document.activeElement).toBe(screen.getByRole("dialog"))

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await settleTransitions()

    expect(document.activeElement).toBe(opener)
  })

  it("leaves the backdrop clickable, so a click outside the dialog still dismisses it", async () => {
    render(<TrustDialog />)
    await openWith("Open")
    const backdrop = getBackdropOf("Trust this site?CancelConfirm")

    expect(backdrop?.closest("[data-floating-ui-inert]")).toBeNull()

    fireEvent.click(backdrop as HTMLElement)
    await settleTransitions()

    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("keeps an autofocused field focused, and still returns focus to the opener", async () => {
    render(
      <TrustDialog>
        {/* biome-ignore lint/a11y/noAutofocus: the case under test */}
        <input aria-label="Name" autoFocus />
      </TrustDialog>
    )
    const opener = await openWith("Open")

    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }))

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await settleTransitions()

    expect(document.activeElement).toBe(opener)
  })

  it("returns focus to the menu button when the dialog was opened from a menu item", async () => {
    const MenuOpenedDialog = () => {
      const [isOpen, setIsOpen] = useState(false)
      return (
        <>
          <ContextMenu>
            <ContextMenuTrigger>More</ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem onClick={() => setIsOpen(true)}>Rename</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
          <Modal analyticsId="test_modal" isOpen={isOpen} onDismiss={() => setIsOpen(false)}>
            <ModalDialog title="Rename" onCloseClick={() => setIsOpen(false)} />
          </Modal>
        </>
      )
    }
    render(<MenuOpenedDialog />)
    const menuButton = await openWith("More")
    await openWith("Rename")

    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    await settleTransitions()

    expect(document.activeElement).toBe(menuButton)
  })

  it("returns focus into the outer dialog when a dialog opened from it closes", async () => {
    const Nested = () => {
      const [isInnerOpen, setIsInnerOpen] = useState(false)
      return (
        <Modal analyticsId="outer_modal" isOpen>
          <ModalDialog title="Outer">
            <button type="button" onClick={() => setIsInnerOpen(true)}>
              Open inner
            </button>
            <Modal
              analyticsId="inner_modal"
              isOpen={isInnerOpen}
              onDismiss={() => setIsInnerOpen(false)}
            >
              <ModalDialog title="Inner" onCloseClick={() => setIsInnerOpen(false)} />
            </Modal>
          </ModalDialog>
        </Modal>
      )
    }
    render(<Nested />)
    await settleTransitions()
    const innerOpener = await openWith("Open inner")

    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Inner" }))

    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    await settleTransitions()

    expect(document.activeElement).toBe(innerOpener)
  })
})

describe("ModalDialog", () => {
  afterEach(cleanup)

  it("is announced as a modal dialog named by its title, with a named close button", async () => {
    render(<TrustDialog />)
    await openWith("Open")

    const dialog = screen.getByRole("dialog", { name: "Trust this site?" })
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy()
  })
})
