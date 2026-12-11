import type { Account } from "@core/domains/keyring/exports"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { type ReactNode, useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ConnectedAccountsPolkadot } from "./ConnectedAccountsPolkadot"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const MLDSA = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"
const FALCON = "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y"

const ACCOUNTS: Account[] = [
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 0 },
  { type: "keypair", curve: "bittensor-mldsa65", address: MLDSA, name: "MLDSA", createdAt: 1 },
  {
    type: "keypair",
    curve: "bittensor-falcon512",
    address: FALCON,
    name: "Falcon",
    createdAt: 2,
  },
]

vi.mock("@ui/components/Drawer", () => ({
  Drawer: ({ isOpen, children }: { isOpen?: boolean; children?: ReactNode }) =>
    isOpen ? <div data-testid="drawer">{children}</div> : null,
}))
vi.mock("@ui/components/Checkbox", () => ({
  Checkbox: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock("@ui/hooks/analytics/useOverlayAnalytics", () => ({
  useMarkOverlayCompleted: () => () => {},
}))
vi.mock("../Account/BittensorRegistration/useBittensorRegistration", () => ({
  useUnregisteredRotatingAddresses: () => new Set<string>(),
}))
vi.mock("../Account/AccountIcon", () => ({ AccountIcon: () => null }))
vi.mock("../Account/AccountTypeIcon", () => ({ AccountTypeIcon: () => null }))
vi.mock("../Account/Address", () => ({ Address: () => null }))

const updates = vi.hoisted(() => ({ count: 0 }))

const SiteAccounts = ({ initiallyConnected }: { initiallyConnected: string[] }) => {
  const [connected, setConnected] = useState(initiallyConnected)
  return (
    <>
      <ConnectedAccountsPolkadot
        activeAccounts={ACCOUNTS.map((acc) => [acc, connected.includes(acc.address)])}
        onUpdateAccounts={(addresses) => {
          updates.count++
          setConnected(addresses)
        }}
      />
      <output data-testid="connected">{connected.join(",")}</output>
    </>
  )
}

const renderSite = (initiallyConnected: string[] = []) =>
  render(<SiteAccounts initiallyConnected={initiallyConnected} />)

const click = (element: Element) =>
  act(async () => {
    fireEvent.click(element)
  })

const clickAccount = (name: string) =>
  click(screen.getAllByText(name)[0]?.closest("button") as Element)

const connectedAddresses = () => screen.getByTestId("connected").textContent?.split(",")

describe("ConnectedAccountsPolkadot", () => {
  afterEach(() => {
    cleanup()
    updates.count = 0
  })

  it("connects a classic account without warning", async () => {
    renderSite()

    await clickAccount("Alice")

    expect(screen.queryByTestId("drawer")).toBeNull()
    expect(connectedAddresses()).toEqual([ALICE])
  })

  it("connects a quantum-resistant account only once the user accepts the warning", async () => {
    renderSite()

    await clickAccount("MLDSA")

    expect(screen.getByTestId("drawer").textContent).toContain("MLDSA")
    expect(connectedAddresses()).toEqual([""])

    await click(screen.getByRole("button", { name: "I understand" }))

    expect(screen.queryByTestId("drawer")).toBeNull()
    expect(connectedAddresses()).toEqual([MLDSA])
  })

  it("leaves the selection unchanged when the user cancels the warning", async () => {
    renderSite([ALICE])

    await clickAccount("MLDSA")
    await click(screen.getByRole("button", { name: "Cancel" }))

    expect(screen.queryByTestId("drawer")).toBeNull()
    expect(connectedAddresses()).toEqual([ALICE])
  })

  it("connects classic accounts at once and warns for the quantum-resistant ones Connect All adds", async () => {
    renderSite()

    await click(screen.getByRole("button", { name: "Connect All" }))

    expect(connectedAddresses()).toEqual([ALICE])
    const drawer = screen.getByTestId("drawer")
    expect(drawer.textContent).toContain("MLDSA")
    expect(drawer.textContent).toContain("Falcon")
    expect(drawer.textContent).not.toContain("Alice")

    await click(screen.getByRole("button", { name: "I understand" }))

    expect(connectedAddresses()).toEqual([ALICE, MLDSA, FALCON])
  })

  it("keeps classic accounts from Connect All when the user cancels the warning", async () => {
    renderSite()

    await click(screen.getByRole("button", { name: "Connect All" }))
    await click(screen.getByRole("button", { name: "Cancel" }))

    expect(connectedAddresses()).toEqual([ALICE])
  })

  it("keeps changes made while the warning is open when the user accepts it", async () => {
    renderSite([ALICE])

    await clickAccount("MLDSA")
    await click(screen.getByRole("button", { name: "Disconnect All" }))
    await click(screen.getByRole("button", { name: "I understand" }))

    expect(connectedAddresses()).toEqual([MLDSA])
  })

  it("saves Connect All even when every account is already connected", async () => {
    renderSite([ALICE, MLDSA, FALCON])

    await click(screen.getByRole("button", { name: "Connect All" }))

    expect(updates.count).toBe(1)
    expect(connectedAddresses()).toEqual([ALICE, MLDSA, FALCON])
  })

  it("does not warn again on a site that already has a quantum-resistant account connected", async () => {
    renderSite([MLDSA])

    await clickAccount("Falcon")

    expect(screen.queryByTestId("drawer")).toBeNull()
    expect(connectedAddresses()).toEqual([MLDSA, FALCON])
  })
})
