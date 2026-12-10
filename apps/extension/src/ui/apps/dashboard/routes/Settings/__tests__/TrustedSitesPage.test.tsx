import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const removePhishingException = vi.hoisted(() => vi.fn())
const removeAllPhishingExceptions = vi.hoisted(() => vi.fn())
const track = vi.hoisted(() => vi.fn())
const exceptions = vi.hoisted(() => ({
  hosts: ["my-preview.pages.dev", "api.workers.dev"],
  urls: ["https://sites.google.com/view/my-dapp"],
}))

vi.mock("@ui/apps/dashboard/layout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock("@ui/api", () => ({ api: { removePhishingException, removeAllPhishingExceptions } }))
vi.mock("@ui/api/track", () => ({ track }))
vi.mock("@ui/state/phishingExceptions", () => ({ usePhishingExceptions: () => exceptions }))

import { TrustedSitesPage } from "../TrustedSitesPage"

const siteNames = () =>
  screen
    .queryAllByRole("button", { name: /^Remove / })
    .flatMap((button) => (button.ariaLabel ? [button.ariaLabel] : []))

const holdClosingAnimation = () => {
  const closing = Promise.withResolvers<void>()
  class RunningTransition {
    playState = "running"
    finished = closing.promise
  }
  vi.stubGlobal("CSSTransition", RunningTransition)
  vi.spyOn(Element.prototype, "getAnimations").mockImplementation(function (this: Element) {
    return this.hasAttribute("data-leave") ? [new RunningTransition() as unknown as Animation] : []
  })
  return () => act(async () => closing.resolve())
}

const openConfirm = async (label: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Remove ${label}` }))
  const dialog = (await screen.findByText("Remove trusted site")).closest("header")?.parentElement
    ?.parentElement as HTMLElement
  await waitFor(() => expect(dialog.hasAttribute("data-transition")).toBe(false))
  return { dialog, confirm: within(dialog).getByRole("button", { name: "Remove" }) }
}

describe("TrustedSitesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    removePhishingException.mockResolvedValue(true)
    removeAllPhishingExceptions.mockResolvedValue(true)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  test("lists every remembered host and URL alphabetically", () => {
    render(<TrustedSitesPage />)

    expect(siteNames()).toEqual([
      "Remove api.workers.dev",
      "Remove https://sites.google.com/view/my-dapp",
      "Remove my-preview.pages.dev",
    ])
  })

  test("filters the list by search, and says when nothing matches", async () => {
    render(<TrustedSitesPage />)
    const search = screen.getByPlaceholderText("Search sites")

    fireEvent.change(search, { target: { value: "PAGES" } })
    await waitFor(() => expect(siteNames()).toEqual(["Remove my-preview.pages.dev"]))

    fireEvent.change(search, { target: { value: "nothing-like-this" } })
    await waitFor(() => expect(screen.getByText("No sites match your search.")).toBeTruthy())
    expect(siteNames()).toEqual([])
  })

  const removeAfterConfirming = async (label: string) => {
    fireEvent.click(screen.getByRole("button", { name: `Remove ${label}` }))
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }))
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove" })).toBeNull())
  }

  test("removes a host or a URL with the exception it was saved as, once confirmed", async () => {
    render(<TrustedSitesPage />)

    await removeAfterConfirming("my-preview.pages.dev")
    await removeAfterConfirming("https://sites.google.com/view/my-dapp")

    await waitFor(() =>
      expect(
        track.mock.calls.filter(([event]) => event === "phishing_site_untrusted")
      ).toHaveLength(2)
    )
    expect(removePhishingException.mock.calls).toEqual([
      [{ host: "my-preview.pages.dev" }],
      [{ url: "https://sites.google.com/view/my-dapp" }],
    ])
  })

  test("asks before removing, and keeps the site when the user cancels", async () => {
    render(<TrustedSitesPage />)

    fireEvent.click(screen.getByRole("button", { name: "Remove my-preview.pages.dev" }))
    expect(await screen.findByText("Remove trusted site")).toBeTruthy()
    expect(removePhishingException).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull())
    expect(removePhishingException).not.toHaveBeenCalled()
  })

  test("removes once when Remove is clicked again while the dialog closes", async () => {
    const finishClosing = holdClosingAnimation()
    render(<TrustedSitesPage />)
    const { dialog, confirm } = await openConfirm("my-preview.pages.dev")

    fireEvent.click(confirm)
    await waitFor(() => expect(dialog.hasAttribute("data-leave")).toBe(true))
    fireEvent.click(confirm)
    await finishClosing()

    expect(removePhishingException.mock.calls).toEqual([[{ host: "my-preview.pages.dev" }]])
  })

  test("removes nothing when Remove is pressed after Escape", async () => {
    const finishClosing = holdClosingAnimation()
    render(<TrustedSitesPage />)
    const { dialog, confirm } = await openConfirm("my-preview.pages.dev")

    confirm.focus()
    fireEvent.keyDown(confirm, { key: "Escape" })
    await waitFor(() => expect(dialog.hasAttribute("data-leave")).toBe(true))
    fireEvent.click(confirm)
    await finishClosing()

    expect(removePhishingException).not.toHaveBeenCalled()
  })

  test("removes every site at once, once confirmed", async () => {
    render(<TrustedSitesPage />)

    fireEvent.click(screen.getByRole("button", { name: "Remove all" }))
    expect(await screen.findByText("Remove all trusted sites")).toBeTruthy()
    expect(removeAllPhishingExceptions).not.toHaveBeenCalled()

    const dialog = screen.getByText("Remove all trusted sites").closest("header")?.parentElement
      ?.parentElement as HTMLElement
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove all" }))

    await waitFor(() => expect(track).toHaveBeenCalledWith("phishing_sites_all_untrusted"))
    expect(removeAllPhishingExceptions).toHaveBeenCalledTimes(1)
    expect(removePhishingException).not.toHaveBeenCalled()
  })

  test("cannot start Remove all again while one is in progress", async () => {
    removeAllPhishingExceptions.mockReturnValue(new Promise(() => {}))
    render(<TrustedSitesPage />)

    fireEvent.click(screen.getByRole("button", { name: "Remove all" }))
    const dialog = (await screen.findByText("Remove all trusted sites")).closest("header")
      ?.parentElement?.parentElement as HTMLElement
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove all" }))

    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Remove all" })[0]).toHaveProperty(
        "disabled",
        true
      )
    )

    await removeAfterConfirming("my-preview.pages.dev")

    expect(screen.getAllByRole("button", { name: "Remove all" })[0]).toHaveProperty(
      "disabled",
      true
    )
  })

  test("explains the empty list, with no search field", () => {
    const { hosts, urls } = exceptions
    exceptions.hosts = []
    exceptions.urls = []
    try {
      render(<TrustedSitesPage />)
      expect(
        screen.getByText(
          "No trusted sites yet. Sites you choose not to be warned about again appear here."
        )
      ).toBeTruthy()
      expect(screen.queryByPlaceholderText("Search sites")).toBeNull()
    } finally {
      exceptions.hosts = hosts
      exceptions.urls = urls
    }
  })
})
