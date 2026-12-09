import type { Account } from "@core/domains/keyring/exports"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { SwapAccountPicker } from "../components/SwapAccountPicker"

const ROTATING = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
const ROTATING_ON_POLKADOT = "14JuRz698nFvwN8oqfT85LMzpRX3nWqakq9ZLgTmpKoR4fen"
const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"

const ACCOUNTS: Account[] = [
  {
    type: "keypair",
    curve: "bittensor-falcon512-rotating",
    address: ROTATING,
    name: "Rotating",
    createdAt: 0,
    pqDescriptor: `0x0206${"11".repeat(64)}`,
  },
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 1 },
]

vi.mock("@ui/state/accounts", () => ({ useAccounts: () => ACCOUNTS }))
const network = vi.hoisted(() => ({ id: "bittensor" }))
vi.mock("@ui/state/chaindata", () => ({
  useToken: () => ({ id: `${network.id}:substrate-native`, networkId: network.id }),
  useNetworkById: () => ({
    id: network.id,
    name: "Bittensor Testnet",
    platform: "polkadot",
    account: "*25519",
  }),
}))
vi.mock("@ui/domains/Account/BittensorRegistration/useBittensorRegistration", () => ({
  useUnregisteredRotatingAddresses: (accounts: Account[]) =>
    new Set(accounts.filter((account) => account.address === ROTATING).map((a) => a.address)),
}))
vi.mock("@ui/hooks/useResolveNsName", () => ({
  useResolveNsName: () => [null, { isNsLookup: false, isNsFetching: false }],
}))
vi.mock("@ui/components/Modal", () => ({
  Modal: ({ isOpen, children }: { isOpen: boolean; children: ReactNode }) =>
    isOpen ? children : null,
}))
vi.mock("@ui/components/ModalDialog", () => ({
  ModalDialog: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("@ui/components/ScrollContainer", () => ({
  ScrollContainer: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("@ui/components/SearchInput", () => ({
  SearchInput: ({ onChange }: { onChange: (value: string) => void }) => (
    <input aria-label="search" onChange={(event) => onChange(event.target.value)} />
  ),
}))
vi.mock("@ui/domains/Account/AccountIcon", () => ({ AccountIcon: () => null }))
vi.mock("@ui/domains/Account/Address", () => ({ Address: () => null }))
vi.mock("@ui/domains/SendFunds/SendFundsAccountsList", () => ({
  SendFundsAccountsList: ({
    accounts,
  }: {
    accounts: (Account & { disabledReason?: string })[]
  }) => (
    <ul>
      {accounts.map((account) => (
        <li
          key={account.address}
        >{`${account.name}: ${account.disabledReason ?? "selectable"}`}</li>
      ))}
    </ul>
  ),
}))

beforeEach(() => {
  network.id = "bittensor"
})
afterEach(cleanup)

const openPicker = (isRecipient = true) => {
  render(
    <SwapAccountPicker
      title="To"
      subtitle="Account"
      tokenId="bittensor:substrate-native"
      allowInput
      isRecipient={isRecipient}
    />
  )
  fireEvent.click(screen.getByRole("button"))
}

it("disables a rotating account that is not registered on the network", () => {
  openPicker()

  expect(screen.getByText("Rotating: Registration required on Bittensor Testnet")).toBeTruthy()
  expect(screen.getByText("Alice: selectable")).toBeTruthy()
})

it("disables the same account when its address is pasted in another format", async () => {
  openPicker()

  await act(async () => {
    fireEvent.change(screen.getByLabelText("search"), { target: { value: ROTATING_ON_POLKADOT } })
  })

  const rows = screen.getAllByRole("listitem").map((row) => row.textContent)
  expect(rows).not.toContainEqual(expect.stringContaining("selectable"))
  expect(rows).toContainEqual(expect.stringContaining("Registration required on Bittensor Testnet"))
})

it("leaves rotating accounts selectable as the sender, which signs only once registered", () => {
  openPicker(false)

  expect(screen.getByText("Rotating: selectable")).toBeTruthy()
})

it("refuses the pasted address of a wallet account the network can't use", async () => {
  network.id = "polkadot"
  openPicker()

  await act(async () => {
    fireEvent.change(screen.getByLabelText("search"), { target: { value: ROTATING_ON_POLKADOT } })
  })

  expect(screen.queryAllByRole("listitem")).toHaveLength(0)
})
