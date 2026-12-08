import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { api } from "@ui/api"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TestWrapper } from "../../../../../tests/TestWrapper"
import { LoginViewManager } from "./Login"

const track = vi.hoisted(() => vi.fn())
vi.mock("@ui/api/track", () => ({ track }))

const authenticate = vi.mocked(api.authenticate)

const MISMATCH_TITLE = "This password doesn't open your accounts"
const REFUSED = "That password doesn't open your accounts. Try a different one."
const UNLOCK_ERROR = "Talisman couldn't open your wallet. Try again or contact support."
const UNLOCK_ERROR_REPORT = { method: "password", reason: "error", error_category: "unknown" }

const renderLogin = () =>
  act(async () => {
    render(
      <TestWrapper>
        <MemoryRouter>
          <LoginViewManager autoTriggerQuickUnlock={false} />
        </MemoryRouter>
      </TestWrapper>
    )
  })

const submitPassword = async (placeholder: string, password: string) => {
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: password } })
  const unlock = screen.getByRole<HTMLButtonElement>("button", { name: "Unlock" })
  await waitFor(() => expect(unlock.disabled).toBe(false))
  await act(async () => {
    fireEvent.click(unlock)
  })
}

const reachMismatchScreen = async () => {
  authenticate.mockResolvedValueOnce("keyring_mismatch")
  await renderLogin()
  await submitPassword("Enter password", "old password")
  await screen.findByText(MISMATCH_TITLE)
}

const unlockFailures = () =>
  track.mock.calls.filter(([event]) => event === "app_unlock_failed").map(([, props]) => props)

describe("lock screen when the password doesn't open the accounts", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
    Element.prototype.scrollTo = () => {}
    authenticate.mockReset()
    track.mockClear()
    window.history.replaceState(null, "", "/popup.html?closeAfterLogin=true")
  })
  afterEach(cleanup)

  it("keeps the lock screen open on a wrong password", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {})
    authenticate.mockResolvedValueOnce("incorrect")
    await renderLogin()
    await submitPassword("Enter password", "wrong password")

    expect(await screen.findByText("Talisman access denied")).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
    close.mockRestore()
  })

  it("tells a failed unlock apart from a wrong password", async () => {
    authenticate.mockResolvedValueOnce("error")
    await renderLogin()
    await submitPassword("Enter password", "password")

    expect(await screen.findByText(UNLOCK_ERROR)).toBeTruthy()
    expect(unlockFailures()).toEqual([UNLOCK_ERROR_REPORT])
  })

  it("asks for another password instead of opening the wallet", async () => {
    await reachMismatchScreen()

    expect(screen.getByPlaceholderText("Enter another password")).toBeDefined()
    expect(screen.queryByText(REFUSED)).toBeNull()
    expect(unlockFailures()).toEqual([
      { method: "password", reason: "keyring_mismatch", error_category: "wrong_password" },
    ])
  })

  it("refuses a password that is wrong or still opens only the old record", async () => {
    await reachMismatchScreen()

    authenticate.mockResolvedValueOnce("incorrect")
    await submitPassword("Enter another password", "typo")
    await screen.findByText(REFUSED)

    authenticate.mockResolvedValueOnce("keyring_mismatch")
    await submitPassword("Enter another password", "old password")
    await waitFor(() => expect(authenticate).toHaveBeenCalledTimes(3))
    await screen.findByText(REFUSED)

    expect(screen.getByText(MISMATCH_TITLE)).toBeDefined()
    expect(unlockFailures().slice(1)).toEqual([
      { method: "password", reason: "rejected", error_category: "wrong_password" },
      { method: "password", reason: "keyring_mismatch", error_category: "wrong_password" },
    ])
  })

  it("shows an unexpected failure as it is", async () => {
    await reachMismatchScreen()

    authenticate.mockRejectedValueOnce(new Error("Background unavailable"))
    await submitPassword("Enter another password", "new password")

    expect(await screen.findByText("Background unavailable")).toBeDefined()
  })

  it("tells a failed unlock apart from a refused password on the mismatch screen", async () => {
    await reachMismatchScreen()

    authenticate.mockResolvedValueOnce("error")
    await submitPassword("Enter another password", "new password")

    expect(await screen.findByText(UNLOCK_ERROR)).toBeDefined()
    expect(screen.queryByText(REFUSED)).toBeNull()
    expect(unlockFailures().slice(1)).toEqual([UNLOCK_ERROR_REPORT])
  })

  it("closes the login window once the other password opens the accounts", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {})
    await reachMismatchScreen()

    authenticate.mockResolvedValueOnce("unlocked")
    await submitPassword("Enter another password", "new password")

    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(authenticate).toHaveBeenLastCalledWith("new password")
    close.mockRestore()
  })

  it("offers help and support, and no way into the wallet", async () => {
    await reachMismatchScreen()

    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)
    ).toEqual(["Unlock", "Help & Support"])

    fireEvent.click(screen.getByRole("button", { name: "Help & Support" }))
    expect(screen.getByText("Need help?")).toBeDefined()

    fireEvent.click(screen.getByRole("button", { name: "Back" }))
    expect(screen.getByText(MISMATCH_TITLE)).toBeDefined()
  })
})
