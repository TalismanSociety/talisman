import type { Account } from "@core/domains/keyring/exports"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { getBittensorPqRegistrationStorageKey } from "@ui/domains/Account/BittensorRegistration/registrationStorageKey"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { AuthorisedSite } from "./AuthorisedSite"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const UNREGISTERED = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
const UNREGISTERED_CONNECTED = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"
const REGISTERED = "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y"

const rotating = (address: string, name: string, createdAt: number): Account => ({
  type: "keypair",
  curve: "bittensor-mldsa65-rotating",
  address,
  name,
  createdAt,
  bittensorPqDescriptor: `0x0204${"11".repeat(64)}`,
})

const ACCOUNTS: Account[] = [
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 0 },
  rotating(UNREGISTERED, "Unregistered", 1),
  rotating(UNREGISTERED_CONNECTED, "Unregistered connected", 2),
  rotating(REGISTERED, "Registered", 3),
]

const SITES = {
  "app.example": {
    id: "app.example",
    url: "https://app.example",
    origin: "",
    addresses: [ALICE, UNREGISTERED_CONNECTED],
  },
}

const authorizedSiteUpdate = vi.hoisted(() =>
  vi.fn((_id: string, _update: { addresses?: string[] }) => {})
)

vi.mock("@ui/api", () => ({
  api: {
    authorizedSiteUpdate,
    subSend: async (_networkId: string, method: string, params: string[]) => {
      if (method === "chain_getFinalizedHead") return "0x01"
      return params[0] === getBittensorPqRegistrationStorageKey(REGISTERED) ? "0x01" : null
    },
  },
}))
vi.mock("@ui/state/authorisedSites", () => ({ useAuthorisedSites: () => SITES }))
vi.mock("@ui/state/accounts", () => ({
  useAccounts: () => ACCOUNTS,
  useAccountByAddress: (address: string) => ACCOUNTS.find((a) => a.address === address) ?? null,
}))
vi.mock("@ui/state/settings", () => ({ useSettingValue: () => false }))
vi.mock("@ui/components/Favicon", () => ({ Favicon: () => null }))
vi.mock("@ui/components/Modal", () => ({ Modal: () => null }))
vi.mock("@ui/components/Accordion", () => ({
  Accordion: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AccordionIcon: () => null,
}))
vi.mock("@ui/domains/Account/AccountIcon", () => ({ AccountIcon: () => null }))
vi.mock("@ui/domains/Account/AccountTypeIcon", () => ({ AccountTypeIcon: () => null }))

const rowOf = (name: string) =>
  screen.getByText(name, { selector: ".truncate" }).parentElement?.parentElement as HTMLElement
const toggleOf = (name: string) => within(rowOf(name)).getByRole<HTMLInputElement>("checkbox")
const lastUpdate = () => authorizedSiteUpdate.mock.lastCall?.[1].addresses

const renderSite = async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthorisedSite id="app.example" provider="polkadot" />
    </QueryClientProvider>
  )
  await waitFor(() => expect(toggleOf("Registered").disabled).toBe(false))
}

beforeEach(() => authorizedSiteUpdate.mockClear())
afterEach(cleanup)

it("connects all accounts except unregistered rotating ones that are not connected yet", async () => {
  await renderSite()

  await act(async () => fireEvent.click(screen.getByText("Connect All")))

  expect(lastUpdate()).toEqual([ALICE, UNREGISTERED_CONNECTED, REGISTERED])
})

it("disables connecting an unregistered rotating account, and says why", async () => {
  await renderSite()

  expect(toggleOf("Unregistered").disabled).toBe(true)
  within(rowOf("Unregistered")).getByText("Register on Bittensor first")
  expect(within(rowOf("Registered")).queryByText("Register on Bittensor first")).toBeNull()
})

it("still disconnects an unregistered rotating account that is already connected", async () => {
  await renderSite()

  expect(toggleOf("Unregistered connected")).toMatchObject({ checked: true, disabled: false })
  await act(async () => fireEvent.click(toggleOf("Unregistered connected")))

  expect(lastUpdate()).toEqual([ALICE])
})
