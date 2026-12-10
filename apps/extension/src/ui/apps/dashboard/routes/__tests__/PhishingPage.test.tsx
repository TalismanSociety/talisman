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

import { PhishingPage, toPhishingPageUrl } from "../PhishingPage"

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

const shownHeading = () =>
  screen.getAllByRole("heading").find((heading) => !heading.closest("[inert]"))?.textContent

describe("PhishingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("location", { ...window.location, replace: leaveTo })
    allowPhishingSite.mockResolvedValue(true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const openTrustStep = async () => {
    await waitFor(() => expect(trustButton()).toHaveProperty("disabled", false))
    fireEvent.click(trustButton())
  }

  const continueButton = () => screen.getByRole("button", { name: "Continue to site" })

  const trust = async (choice: RegExp) => {
    await openTrustStep()
    fireEvent.click(await screen.findByRole("radio", { name: choice }))
    await act(async () => {
      fireEvent.click(continueButton())
    })
  }

  test("leaves for the Talisman website", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    const exits = screen
      .getAllByRole("link", { name: "Get me out of here" })
      .filter((link) => !link.closest("[inert]"))

    expect(exits.map((link) => link.getAttribute("href"))).toEqual([
      "https://talisman.xyz",
      "https://talisman.xyz",
    ])
  })

  test("adds the site to trusted sites when the user chooses to", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await trust(/Always trust this site/)

    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(site))
    expect(allowPhishingSite).toHaveBeenCalledWith(site, "lists", true, {
      host: "my-preview.pages.dev",
    })
    expect(track).toHaveBeenCalledWith("phishing_site_trusted", {
      protection_source: "lists",
      remembered: true,
    })
  })

  test("trusts the site until the browser restarts when the user chooses to", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await trust(/Just this session/)

    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(site))
    expect(allowPhishingSite).toHaveBeenCalledWith(site, "lists", false, {
      host: "my-preview.pages.dev",
    })
  })

  test("trusts the site for this session unless the user picks otherwise", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await openTrustStep()
    await act(async () => {
      fireEvent.click(continueButton())
    })

    expect(allowPhishingSite).toHaveBeenCalledWith(site, "lists", false, {
      host: "my-preview.pages.dev",
    })
  })

  test("sends one choice even when the user clicks twice", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    allowPhishingSite.mockReturnValue(new Promise(() => {}))
    renderWarning(site)

    await trust(/Always trust this site/)
    fireEvent.click(continueButton())

    expect(allowPhishingSite).toHaveBeenCalledTimes(1)
  })

  test("locks the choice while it is being saved", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    allowPhishingSite.mockReturnValue(new Promise(() => {}))
    renderWarning(site)

    await trust(/Always trust this site/)
    fireEvent.keyDown(document, { key: "Escape" })
    fireEvent.click(screen.getByRole("button", { name: "Back" }))

    expect(shownHeading()).toBe("Trust this site?")
    expect(screen.getByRole("radio", { name: /Just this session/ })).toHaveProperty(
      "disabled",
      true
    )
  })

  test.each([
    ["the back button", () => fireEvent.click(screen.getByRole("button", { name: "Back" }))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("saves nothing when the user goes back with %s", async (_, goBack) => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    await openTrustStep()
    await waitFor(() => expect(shownHeading()).toBe("Trust this site?"))
    goBack()

    await waitFor(() => expect(document.activeElement).toBe(trustButton()))
    expect(shownHeading()).toBe("Warning")
    expect(allowPhishingSite).not.toHaveBeenCalled()
  })

  test("keeps the scope it shows when the lists change meanwhile", async () => {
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

    await openTrustStep()
    await waitFor(() => expect(shownHeading()).toBe("Trust this page?"))
    await act(() => client.refetchQueries({ queryKey: ["phishingException", page] }))
    await act(async () => {
      fireEvent.click(continueButton())
    })

    expect(allowPhishingSite).toHaveBeenCalledWith(page, "lists", false, { url: page })
  })

  test("asks about the page only, when only the page is listed", async () => {
    getPhishingException.mockResolvedValue({ url: page })
    renderWarning(`${page}?ref=link`)

    await openTrustStep()

    await waitFor(() => expect(shownHeading()).toBe("Trust this page?"))
    expect(screen.getByRole("radio", { name: /Always trust this page/ })).toBeTruthy()
  })

  test("opens the site without trusting it once the lists stop flagging it", async () => {
    getPhishingException.mockResolvedValue(null)
    renderWarning(page)

    await openTrustStep()

    expect(leaveTo).toHaveBeenCalledWith(page)
    expect(allowPhishingSite).not.toHaveBeenCalled()
  })

  test("opens the site without trusting it when the lists drop it while the user decides", async () => {
    getPhishingException.mockResolvedValueOnce({ url: page }).mockResolvedValue(null)
    allowPhishingSite.mockResolvedValueOnce(false)
    renderWarning(page)

    await trust(/Always trust this page/)

    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(page))
    expect(allowPhishingSite).toHaveBeenCalledTimes(1)
    expect(track).not.toHaveBeenCalledWith("phishing_site_trusted", expect.anything())
  })

  test("offers no way through for a URL that is not a website", async () => {
    getPhishingException.mockResolvedValue(null)
    renderWarning("file:///etc/passwd")

    await waitFor(() => expect(getPhishingException).toHaveBeenCalled())

    expect(trustButton()).toHaveProperty("disabled", true)
  })

  test("asks again when the lists changed since the warning was shown", async () => {
    getPhishingException
      .mockResolvedValueOnce({ url: page })
      .mockResolvedValue({ host: "sites.google.com" })
    allowPhishingSite.mockResolvedValueOnce(false)
    renderWarning(page)

    await trust(/Always trust this page/)
    await waitFor(() => expect(getPhishingException).toHaveBeenCalledTimes(2))
    fireEvent.click(trustButton())

    await waitFor(() => expect(shownHeading()).toBe("Trust this site?"))
    expect(leaveTo).not.toHaveBeenCalled()
    expect(track).not.toHaveBeenCalledWith("phishing_site_trusted", expect.anything())
  })
})

describe("toPhishingPageUrl", () => {
  const route = (url: string) => `/phishing-page-detected/${encodeURIComponent(url)}`

  test.each([
    "https://docs.example/guide/AC%2FDC",
    "https://dapp.example/login?next=https%3A%2F%2Fapp.example%2F",
    "https://my-preview.pages.dev/app",
  ])("reads %s as it was flagged", (url) => {
    expect(toPhishingPageUrl(route(url))).toBe(url)
  })

  test.each([
    "/portfolio",
    "/phishing-page-detected/",
    "/phishing-page-detected/https%3A%2F%2Fa.example/b",
    "/phishing-page-detected/%E0%A4%A",
  ])("finds no flagged URL in %s", (pathname) => {
    expect(toPhishingPageUrl(pathname)).toBeNull()
  })
})
