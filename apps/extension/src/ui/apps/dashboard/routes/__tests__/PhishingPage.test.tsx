import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const getPhishingException = vi.hoisted(() => vi.fn())
const allowPhishingSite = vi.hoisted(() => vi.fn())
const track = vi.hoisted(() => vi.fn())
const leaveTo = vi.fn()

vi.mock("@ui/api", () => ({ api: { getPhishingException, allowPhishingSite } }))
vi.mock("@ui/api/track", () => ({ track }))
vi.mock("@ui/hooks/analytics/screens", () => ({ useVirtualScreen: () => {} }))

import { PhishingPage } from "../PhishingPage"

const site = "https://my-preview.pages.dev/app"
const page = "https://sites.google.com/view/my-dapp"

const renderWarning = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/?source=lists"]}>
        <PhishingPage url={url} />
      </MemoryRouter>
    </QueryClientProvider>
  )

const trustButton = () => screen.getByRole("button", { name: "I trust this site" })

describe("PhishingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("location", { ...window.location, replace: leaveTo })
    allowPhishingSite.mockResolvedValue(true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const trust = async (choice: string) => {
    await waitFor(() => expect(trustButton()).toHaveProperty("disabled", false))
    fireEvent.click(trustButton())
    const choiceButton = await screen.findByRole("button", { name: choice })
    await act(async () => {
      fireEvent.click(choiceButton)
    })
  }

  test("adds the site to trusted sites when the user chooses to", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await trust("Add to trusted sites")

    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(site))
    expect(allowPhishingSite).toHaveBeenCalledWith(site, true, { host: "my-preview.pages.dev" })
    expect(track).toHaveBeenCalledWith("phishing_site_trusted", {
      protection_source: "lists",
      remembered: true,
    })
  })

  test("trusts the site until the browser restarts when the user chooses to", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await trust("Until I restart my browser")

    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(site))
    expect(allowPhishingSite).toHaveBeenCalledWith(site, false, { host: "my-preview.pages.dev" })
  })

  test("sends one choice even when the user clicks twice", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    allowPhishingSite.mockReturnValue(new Promise(() => {}))
    renderWarning(site)

    await trust("Add to trusted sites")
    fireEvent.click(screen.getByRole("button", { name: "Until I restart my browser" }))
    fireEvent.click(screen.getByRole("button", { name: "Add to trusted sites" }))

    expect(allowPhishingSite).toHaveBeenCalledTimes(1)
  })

  test("keeps the dialog open while the choice is being saved", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    allowPhishingSite.mockReturnValue(new Promise(() => {}))
    renderWarning(site)

    await trust("Add to trusted sites")
    fireEvent.keyDown(document, { key: "Escape" })

    await expect(
      waitFor(
        () => expect(screen.queryByRole("button", { name: "Add to trusted sites" })).toBeNull(),
        { timeout: 500 }
      )
    ).rejects.toThrow()
  })

  test("saves nothing when the user closes the dialog", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await waitFor(() => expect(trustButton()).toHaveProperty("disabled", false))
    fireEvent.click(trustButton())
    await screen.findByText("Trust this site?")
    fireEvent.keyDown(document, { key: "Escape" })

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Add to trusted sites" })).toBeNull()
    )
    expect(allowPhishingSite).not.toHaveBeenCalled()
  })

  test("keeps the scope the dialog shows when the opener is pressed again", async () => {
    getPhishingException
      .mockResolvedValueOnce({ url: page })
      .mockResolvedValue({ host: "sites.google.com" })
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/?source=lists"]}>
          <PhishingPage url={page} />
        </MemoryRouter>
      </QueryClientProvider>
    )

    await waitFor(() => expect(trustButton()).toHaveProperty("disabled", false))
    fireEvent.click(trustButton())
    await screen.findByText("Trust this page?")
    await act(() => client.refetchQueries({ queryKey: ["phishingException", page] }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    fireEvent.click(trustButton())

    expect(screen.getByText("Trust this page?")).toBeTruthy()
    expect(screen.queryByText("Trust this site?")).toBeNull()
  })

  test("asks about the page only, when only the page is listed", async () => {
    getPhishingException.mockResolvedValue({ url: page })
    renderWarning(`${page}?ref=link`)

    await waitFor(() => expect(trustButton()).toHaveProperty("disabled", false))
    fireEvent.click(trustButton())

    expect(await screen.findByText("Trust this page?")).toBeTruthy()
  })

  test("asks again when the lists changed since the warning was shown", async () => {
    getPhishingException
      .mockResolvedValueOnce({ url: page })
      .mockResolvedValue({ host: "sites.google.com" })
    allowPhishingSite.mockResolvedValueOnce(false)
    renderWarning(page)

    await trust("Add to trusted sites")
    await waitFor(() => expect(getPhishingException).toHaveBeenCalledTimes(2))
    fireEvent.click(trustButton())

    expect(await screen.findByText("Trust this site?")).toBeTruthy()
    expect(leaveTo).not.toHaveBeenCalled()
    expect(track).not.toHaveBeenCalledWith("phishing_site_trusted", expect.anything())
  })
})
