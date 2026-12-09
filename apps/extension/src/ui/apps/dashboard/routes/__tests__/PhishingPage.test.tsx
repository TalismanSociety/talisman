import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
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

  test("remembers the site the user confirmed when they tick the checkbox", async () => {
    getPhishingException.mockResolvedValue({ host: "my-preview.pages.dev" })
    renderWarning(site)

    const checkbox = await screen.findByLabelText("Don't warn me again for this site")
    await waitFor(() => expect(checkbox).toHaveProperty("disabled", false))
    fireEvent.click(checkbox)
    fireEvent.click(trustButton())

    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(site))
    expect(allowPhishingSite).toHaveBeenCalledWith(site, true, { host: "my-preview.pages.dev" })
    expect(track).toHaveBeenCalledWith("phishing_site_trusted", {
      protection_source: "lists",
      remembered: true,
    })
  })

  test("offers to skip warnings for the page only, when only the page is listed", async () => {
    getPhishingException.mockResolvedValue({ url: page })
    renderWarning(`${page}?ref=link`)

    expect(await screen.findByLabelText("Don't warn me again for this page")).toBeTruthy()
  })

  test("drops the tick when the scope it was given for changes", async () => {
    getPhishingException
      .mockResolvedValueOnce({ url: page })
      .mockResolvedValue({ host: "sites.google.com" })
    const client = new QueryClient()
    const view = (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/?source=lists"]}>
          <PhishingPage url={page} />
        </MemoryRouter>
      </QueryClientProvider>
    )
    render(view)

    fireEvent.click(await screen.findByLabelText("Don't warn me again for this page"))
    await client.refetchQueries({ queryKey: ["phishingException", page] })

    expect(await screen.findByLabelText("Don't warn me again for this site")).toHaveProperty(
      "checked",
      false
    )
    fireEvent.click(trustButton())
    await waitFor(() => expect(allowPhishingSite).toHaveBeenCalled())
    expect(allowPhishingSite).toHaveBeenCalledWith(page, false, { host: "sites.google.com" })
  })

  test("asks again when the lists changed since the warning was shown", async () => {
    getPhishingException
      .mockResolvedValueOnce({ url: page })
      .mockResolvedValue({ host: "sites.google.com" })
    allowPhishingSite.mockResolvedValue(false)
    renderWarning(page)

    const checkbox = await screen.findByLabelText("Don't warn me again for this page")
    fireEvent.click(checkbox)
    fireEvent.click(trustButton())

    expect(await screen.findByLabelText("Don't warn me again for this site")).toHaveProperty(
      "checked",
      false
    )
    expect(leaveTo).not.toHaveBeenCalled()
    expect(track).not.toHaveBeenCalled()
  })
})
