import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const NETWORKS: Record<string, { id: string; name: string }> = {
  bittensor: { id: "bittensor", name: "Bittensor" },
  "bittensor-testnet": { id: "bittensor-testnet", name: "Bittensor Testnet" },
}

vi.mock("@ui/api/track", () => ({ track: vi.fn() }))
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 48,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 48,
        start: index * 48,
      })),
  }),
}))

const wizard = vi.hoisted(() => ({ state: {} as Record<string, unknown>, changeNetwork: vi.fn() }))

vi.mock("@ui/domains/Account/BittensorRegistration/useBittensorRegisterModal", () => ({
  useBittensorRegisterModal: () => ({
    isOpen: true,
    args: { address: "5x" },
    openKey: 1,
    close: vi.fn(),
  }),
}))
vi.mock("@ui/domains/Account/BittensorRegistration/useBittensorRegisterWizard", () => ({
  BittensorRegisterWizardProvider: ({ children }: { children: unknown }) => children,
  useBittensorRegisterWizard: () => ({ ...wizard.state, changeNetwork: wizard.changeNetwork }),
}))
vi.mock("@ui/state/chaindata", () => ({
  useNetworkById: (id?: string | null) => (id ? (NETWORKS[id] ?? null) : null),
  useNetworksMapById: () => NETWORKS,
}))
vi.mock("@ui/hooks/analytics/flows", () => ({
  flows: { bittensor_registration: { failed: vi.fn() } },
  useFlow: vi.fn(),
}))
vi.mock("@ui/domains/Staking/Bond/BondAccountPicker", () => ({ BondAccountPicker: () => null }))
vi.mock("@ui/domains/Staking/Bond/BondAccountPillButton", () => ({
  BondAccountPillButton: () => null,
}))
vi.mock("@ui/domains/Staking/shared/StakingAccountDisplay", () => ({
  StakingAccountDisplay: () => null,
}))
vi.mock("@ui/domains/Staking/shared/StakingFeeEstimate", () => ({ StakingFeeEstimate: () => null }))
vi.mock("@ui/domains/Transactions", () => ({ TxProgress: () => null }))
vi.mock("@ui/domains/Transactions/SapiSendButton", () => ({
  SapiSendButton: ({ label, disabled }: { label: string; disabled?: boolean }) => (
    <button type="button" disabled={disabled}>
      {label}
    </button>
  ),
}))
vi.mock("@ui/domains/Asset/TokensAndFiat", () => ({ TokensAndFiat: () => null }))
vi.mock("@ui/domains/Networks/NetworkLogo", () => ({ NetworkLogo: () => null }))
vi.mock("@ui/domains/Staking/Bittensor/components/BittensorStakingModalHeader", () => ({
  BittensorStakingModalHeader: ({ title }: { title: string }) => <div>{title}</div>,
}))

import { BittensorRegisterModal } from "./BittensorRegisterModal"

const sized = (name: "offsetHeight" | "offsetWidth", value: number) =>
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value })

const setWizard = (networkIds: string[], networkId: string) => {
  wizard.state = {
    step: "form",
    account: { address: "5x" },
    networkId,
    networkIds,
    nativeToken: null,
    payers: [{ address: "5y" }],
    payer: { address: "5y" },
    isPayer: () => false,
    deposit: undefined,
    hasEnoughFunds: true,
    canRegister: true,
    setPayer: vi.fn(),
    onSubmitted: vi.fn(),
  }
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 350))))
const networkButton = (name: string) =>
  screen.getByText(name, { selector: "div.grow" }).closest("button") as HTMLElement

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("BittensorRegisterModal network picker", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub)
    sized("offsetHeight", 600)
    sized("offsetWidth", 400)
    wizard.changeNetwork.mockClear()
  })
  afterEach(cleanup)

  it("switches to the network picked in the list", async () => {
    setWizard(["bittensor", "bittensor-testnet"], "bittensor")
    render(<BittensorRegisterModal />)
    await settle()
    fireEvent.click(networkButton("Bittensor"))
    await settle()

    fireEvent.click(screen.getByRole("button", { name: "Bittensor Testnet" }))
    await settle()

    expect(wizard.changeNetwork).toHaveBeenCalledWith("bittensor-testnet")
    expect(screen.queryByText("Select Network")).toBeNull()
  })

  it("lets the user switch away from a network that is switched off", async () => {
    setWizard(["bittensor"], "bittensor-testnet")
    render(<BittensorRegisterModal />)
    await settle()

    expect(networkButton("Bittensor Testnet")).not.toHaveProperty("disabled", true)
  })

  it("has nothing to switch to when the current network is the only one", async () => {
    setWizard(["bittensor"], "bittensor")
    render(<BittensorRegisterModal />)
    await settle()

    expect(networkButton("Bittensor")).toHaveProperty("disabled", true)
  })

  it("keeps the current network when the picked one was switched off while the list was open", async () => {
    setWizard(["bittensor", "bittensor-testnet"], "bittensor")
    const view = render(<BittensorRegisterModal />)
    await settle()
    fireEvent.click(networkButton("Bittensor"))
    await settle()

    setWizard(["bittensor"], "bittensor")
    view.rerender(<BittensorRegisterModal />)
    await settle()
    fireEvent.click(screen.getByRole("button", { name: "Bittensor Testnet" }))
    await settle()

    expect(wizard.changeNetwork).not.toHaveBeenCalled()
    expect(screen.queryByText("Select Network")).toBeNull()
  })
})
