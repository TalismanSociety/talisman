import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, test, vi } from "vitest"

const removePhishingException = vi.hoisted(() => vi.fn())
const track = vi.hoisted(() => vi.fn())
const exceptions = vi.hoisted(() => ({
  hosts: ["my-preview.pages.dev", "api.workers.dev"],
  urls: ["https://sites.google.com/view/my-dapp"],
}))

vi.mock("@ui/apps/dashboard/layout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock("@ui/api", () => ({ api: { removePhishingException } }))
vi.mock("@ui/api/track", () => ({ track }))
vi.mock("@ui/state/phishingExceptions", () => ({ usePhishingExceptions: () => exceptions }))

import { TrustedSitesPage } from "../TrustedSitesPage"

const siteNames = () =>
  screen.queryAllByRole("button", { name: /^Remove / }).map((button) => button.ariaLabel)

describe("TrustedSitesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    removePhishingException.mockResolvedValue(true)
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

  test("removes a host or a URL with the exception it was saved as", async () => {
    render(<TrustedSitesPage />)

    fireEvent.click(screen.getByRole("button", { name: "Remove my-preview.pages.dev" }))
    fireEvent.click(
      screen.getByRole("button", { name: "Remove https://sites.google.com/view/my-dapp" })
    )

    await waitFor(() => expect(track).toHaveBeenCalledTimes(2))
    expect(removePhishingException.mock.calls).toEqual([
      [{ host: "my-preview.pages.dev" }],
      [{ url: "https://sites.google.com/view/my-dapp" }],
    ])
    expect(track).toHaveBeenCalledWith("phishing_site_untrusted")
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
