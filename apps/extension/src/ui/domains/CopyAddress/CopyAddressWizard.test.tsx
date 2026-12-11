import type { Account } from "@core/domains/keyring/exports"
import { encodeBittensorPqReceivingAddress, hex } from "@talismn/crypto"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { BittensorRegistration } from "../Account/BittensorRegistration/useBittensorRegistration"
import { CopyAddressWizard } from "./CopyAddressWizard"
import type { CopyAddressWizardInputs } from "./types"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const BOB = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"
const BOB_ON_POLKADOT = "14E5nqKAp3oAJcmzgZhUD2RcptBeUBScxKHgJKU4HPNcKVf3"
const ROTATING = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"

const ROTATING_DESCRIPTOR = `0x0204${"11".repeat(64)}` as const
const ROTATING_RECEIVING_ADDRESS = encodeBittensorPqReceivingAddress(
  hex.decode(ROTATING_DESCRIPTOR.slice(2))
)

const ACCOUNTS: Account[] = [
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 0 },
  { type: "keypair", curve: "sr25519", address: BOB, name: "Bob", createdAt: 1 },
  {
    type: "keypair",
    curve: "bittensor-mldsa65-rotating",
    address: ROTATING,
    name: "Rotating",
    createdAt: 2,
    pqDescriptor: ROTATING_DESCRIPTOR,
  },
]

const POLKADOT = {
  id: "polkadot",
  name: "Polkadot",
  platform: "polkadot",
  account: "*25519",
  prefix: 0,
}
const BITTENSOR = {
  id: "bittensor",
  name: "Bittensor",
  platform: "polkadot",
  account: "*25519",
  prefix: 42,
}
const NETWORKS: Record<string, typeof POLKADOT> = { polkadot: POLKADOT, bittensor: BITTENSOR }

const copyAddress = vi.hoisted(() =>
  vi.fn(async (_address: string, _onQrClick?: () => void) => true)
)

vi.mock("@ui/util/copyAddress", () => ({ copyAddress }))

const rotatingRegistration = vi.hoisted(() => ({ value: "unknown" as BittensorRegistration }))

vi.mock("../Account/BittensorRegistration/useBittensorRegistration", () => ({
  useBittensorRegistration: (account?: Account | null): BittensorRegistration =>
    account?.address === ROTATING ? rotatingRegistration.value : "not-needed",
}))

const closeCopyAddress = vi.hoisted(() => vi.fn())
const openRegister = vi.hoisted(() => vi.fn())

vi.mock("./useCopyAddressModal", () => ({
  useCopyAddressModal: () => ({ open: vi.fn(), close: closeCopyAddress, isOpen: true, inputs: {} }),
}))

vi.mock("../Account/BittensorRegistration/useBittensorRegisterModal", () => ({
  useBittensorRegisterModal: () => ({ open: openRegister }),
}))

vi.mock("@ui/hooks/analytics/flows", () => ({
  flows: { receive: { completed: vi.fn() } },
  useFlow: vi.fn(),
}))

vi.mock("@ui/state/accounts", () => ({
  useAccounts: () => ACCOUNTS,
  useAccountByAddress: (address?: string) => ACCOUNTS.find((a) => a.address === address),
}))

vi.mock("@ui/state/chaindata", () => ({
  getNetworkById$: vi.fn(),
  useNetworkByGenesisHash: () => null,
  useNetworkById: (id?: string | null) => (id ? (NETWORKS[id] ?? null) : null),
  useNetworks: () => Object.values(NETWORKS),
  useNetworksMapById: () => NETWORKS,
  useToken: () => null,
}))

vi.mock("@ui/state/balances", () => ({
  useBalancesByAddress: () => ({ each: [] }),
  useIsBalanceInitializing: () => false,
}))

vi.mock("@ui/state/bittensor", () => ({ BITTENSOR_NETWORK_ID: "bittensor" }))

vi.mock("@ui/hooks/useBalancesFiatTotalPerNetwork", () => ({
  useBalancesFiatTotalPerNetwork: () => ({}),
}))

vi.mock("@ui/components/ScrollContainer", () => ({
  ScrollContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock("../Account/AccountIcon", () => ({ AccountIcon: () => null }))
vi.mock("../Account/AccountTypeIcon", () => ({ AccountTypeIcon: () => null }))
vi.mock("../Networks/NetworkLogo", () => ({ NetworkLogo: () => null }))
vi.mock("./TextQrCode", () => ({
  TextQrCode: ({ data }: { data: string }) => <div data-testid="qr">{data}</div>,
}))

const renderWizard = (inputs: CopyAddressWizardInputs) =>
  act(async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CopyAddressWizard inputs={inputs} />
      </QueryClientProvider>
    )
  })

const click = (element: Element) =>
  act(async () => {
    fireEvent.click(element)
  })

const pickAccount = (name: string) => click(screen.getByText(name).closest("button") as Element)

const clickBack = () => click(screen.getByRole("button", { name: "Back" }))

const getRowIcons = (rowName: string) => {
  const row = screen.getByText(rowName).parentElement?.parentElement as HTMLElement
  const [qrIcon, copyIcon] = within(row).getAllByRole("button")
  return { qrIcon: qrIcon as Element, copyIcon: copyIcon as Element }
}

const clickRowCopyIcon = (rowName: string) => click(getRowIcons(rowName).copyIcon)

const clickRowQrIcon = (rowName: string) => click(getRowIcons(rowName).qrIcon)

describe("CopyAddressWizard", () => {
  beforeEach(() => {
    copyAddress.mockClear()
    closeCopyAddress.mockClear()
    openRegister.mockClear()
    rotatingRegistration.value = "unknown"
  })
  afterEach(cleanup)

  it("does not offer back on the first page of the wizard", async () => {
    await renderWizard({})

    screen.getByText("Select account")
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
  })

  it("steps back from the network picker to the account list", async () => {
    await renderWizard({})
    await pickAccount("Alice")

    await clickBack()

    screen.getByText("Select account")
    screen.getByText("Bob")
  })

  it("carries a new pick through after stepping back", async () => {
    await renderWizard({})
    await pickAccount("Alice")
    await clickBack()

    await pickAccount("Bob")

    screen.getByText("Select network")
    await clickRowCopyIcon("Polkadot")
    expect(copyAddress.mock.lastCall?.[0]).toBe(BOB_ON_POLKADOT)
  })

  it("does not offer back when the flow opens with the address already chosen", async () => {
    await renderWizard({ address: BOB })

    screen.getByText("Select network")
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
  })

  it("warns under the network list that funds sent to a quantum-resistant account on other networks are lost", async () => {
    const WARNING = /Funds sent to them on any other network will be lost forever/

    await renderWizard({ address: ALICE })
    expect(screen.queryByText(WARNING)).toBeNull()
    cleanup()

    await renderWizard({ address: ROTATING })
    screen.getByText(WARNING)
  })

  it("sends a quantum-resistant account picked from the generic format back to the network list", async () => {
    await renderWizard({})
    await pickAccount("Alice")
    await clickRowQrIcon("Substrate (Generic)")
    expect(screen.getByTestId("qr").textContent).toBe(ALICE)

    await click(screen.getByText("Alice").closest("button") as Element)
    await pickAccount("Rotating")

    screen.getByText("Select network")
    expect(screen.queryByText("Substrate (Generic)")).toBeNull()
    expect(screen.queryByTestId("qr")).toBeNull()
    expect(screen.queryByRole("button", { name: "Copy Address" })).toBeNull()
  })

  it("copies the receiving address from the row of a network where a rotating account isn't registered", async () => {
    rotatingRegistration.value = "unregistered"
    await renderWizard({ address: ROTATING })

    expect(screen.getAllByText(/· Not registered$/)).toHaveLength(1)
    await clickRowCopyIcon("Bittensor")

    expect(copyAddress).toHaveBeenCalledWith(ROTATING_RECEIVING_ADDRESS, expect.any(Function))
  })

  it("shows the receiving address on the page of a network where a rotating account isn't registered", async () => {
    rotatingRegistration.value = "unregistered"
    await renderWizard({ address: ROTATING })

    await clickRowQrIcon("Bittensor")

    screen.getByText("Your Bittensor receiving address")
    expect(screen.getByTestId("qr").textContent).toBe(ROTATING_RECEIVING_ADDRESS)
  })

  it("copies the receiving address or opens registration on a preset network where a rotating account isn't registered", async () => {
    rotatingRegistration.value = "unregistered"
    await renderWizard({ address: ROTATING, networkId: "bittensor" })

    screen.getByText(
      "Not registered on Bittensor yet. A wallet that supports quantum-resistant accounts registers it with the first payment and pays the one-time deposit."
    )
    await click(screen.getByRole("button", { name: "Copy Address" }))
    expect(copyAddress).toHaveBeenCalledWith(ROTATING_RECEIVING_ADDRESS, expect.any(Function))

    await click(screen.getByRole("button", { name: "Register it yourself" }))
    expect(closeCopyAddress).toHaveBeenCalled()
    expect(openRegister).toHaveBeenCalledWith({
      address: ROTATING,
      networkId: "bittensor",
      entry: "receive",
    })
  })

  it("offers no action on the network row while registration is being checked", async () => {
    await renderWizard({ address: ROTATING })

    const row = screen.getByText("Checking registration…").parentElement?.parentElement
      ?.parentElement as HTMLElement
    expect(within(row).queryAllByRole("button")).toEqual([])
  })
})
