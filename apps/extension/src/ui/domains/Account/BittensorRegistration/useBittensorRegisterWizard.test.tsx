import type { Account } from "@core/domains/keyring/exports"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { beforeEach, expect, it, vi } from "vitest"

import {
  BittensorRegisterWizardProvider,
  useBittensorRegisterWizard,
} from "./useBittensorRegisterWizard"

const ROTATING = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
const OTHER_ROTATING = "5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy"
const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const BOB = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"
const ETHEREUM = "0x0000000000000000000000000000000000000001"
const POLKADOT_VAULT = "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y"

const DEPOSIT = 1_000n
const ALICE_FEE = 100n
const BOB_FEE = 5_000n
const BALANCES: Record<string, bigint> = {
  [ALICE]: 100_000n,
  [BOB]: DEPOSIT + ALICE_FEE + 50n,
  [ETHEREUM]: 1_000_000n,
  [POLKADOT_VAULT]: 1_000_000n,
  [OTHER_ROTATING]: 1_000_000n,
}

const ACCOUNTS: Account[] = [
  {
    type: "keypair",
    curve: "bittensor-mldsa65-rotating",
    address: ROTATING,
    name: "Rotating",
    createdAt: 0,
    pqDescriptor: `0x0204${"11".repeat(64)}`,
  },
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 1 },
  { type: "keypair", curve: "sr25519", address: BOB, name: "Bob", createdAt: 2 },
  { type: "keypair", curve: "ethereum", address: ETHEREUM, name: "Ethereum", createdAt: 3 },
  {
    type: "polkadot-vault",
    address: POLKADOT_VAULT,
    name: "Polkadot Vault",
    createdAt: 4,
    genesisHash: "0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c3",
  },
  {
    type: "keypair",
    curve: "bittensor-mldsa65-rotating",
    address: OTHER_ROTATING,
    name: "Other rotating",
    createdAt: 5,
    pqDescriptor: `0x0204${"22".repeat(64)}`,
  },
]

const bobFee = vi.hoisted(() => ({ resolve: null as null | ((fee: bigint) => void) }))
const network = vi.hoisted(() => ({
  hashedAccountsEnabled: true as boolean | Error | Promise<boolean>,
}))
const registration = vi.hoisted(() => ({
  value: "unregistered" as string,
  hasCheckFailed: false,
  isCachedAnswer: false,
  unregisteredAddresses: new Set<string>(),
}))
const nativeToken = vi.hoisted(() => ({ existentialDeposit: "0" }))

const sapi = {
  id: "bittensor",
  chainId: "bittensor",
  getConstant: (pallet: string) => (pallet === "Timestamp" ? 6_000n : DEPOSIT),
  getStorage: async (pallet: string) => {
    if (pallet === "System") return 100
    if (pallet === "AdminUtils") {
      if (network.hashedAccountsEnabled instanceof Error) throw network.hashedAccountsEnabled
      return network.hashedAccountsEnabled
    }
    return DEPOSIT
  },
  getDecodedCall: (pallet: string, method: string, args: unknown) => ({ pallet, method, args }),
  getExtrinsicPayload: async (
    _pallet: string,
    _method: string,
    _args: unknown,
    { address }: { address: string }
  ) => ({ payload: { address, blockNumber: "0x64" } }),
  getFeeEstimate: (payload: { address: string }) =>
    payload.address === ALICE
      ? Promise.resolve(ALICE_FEE)
      : new Promise<bigint>((resolve) => {
          bobFee.resolve = resolve
        }),
}

vi.mock("./useBittensorRegisterModal", () => ({
  useBittensorRegisterModal: () => ({
    args: { address: ROTATING, networkId: "bittensor", entry: "portfolio" },
    isOpen: true,
  }),
}))
vi.mock("./useBittensorRegistration", () => ({
  useBittensorRegistrationCheck: () => ({
    registration: registration.value,
    hasCheckFailed: registration.hasCheckFailed,
    isCachedAnswer: registration.isCachedAnswer,
  }),
  useUnregisteredRotatingAddresses: () => registration.unregisteredAddresses,
}))
vi.mock("@ui/state/accounts", () => ({
  useAccounts: () => ACCOUNTS,
  useAccountByAddress: (address?: string | null) =>
    ACCOUNTS.find((account) => account.address === address) ?? null,
}))
vi.mock("@ui/state/balances", () => ({
  useBalance: (address?: string | null) =>
    address ? { transferable: { planck: BALANCES[address] ?? 0n } } : null,
  useBalances: () => ({
    find: ({ address }: { address: string }) => ({
      each: [{ transferable: { planck: BALANCES[address] ?? 0n } }],
    }),
  }),
}))
vi.mock("@ui/state/bittensor", () => ({
  useBittensorNetworkIds: () => ["bittensor"],
  sortBittensorNetworkIds: (ids: string[]) => ids,
}))
vi.mock("@ui/state/chaindata", () => ({
  useToken: () => ({
    id: "bittensor:substrate-native",
    networkId: "bittensor",
    symbol: "TAO",
    existentialDeposit: nativeToken.existentialDeposit,
  }),
  useNetworkById: () => ({
    id: "bittensor",
    platform: "polkadot",
    account: "*25519",
    genesisHash: "0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03",
  }),
}))
vi.mock("@ui/hooks/sapi/useScaleApi", () => ({ useScaleApi: () => ({ data: sapi }) }))
vi.mock("@ui/hooks/analytics/flows", () => ({
  flows: { bittensor_registration: { submitted: vi.fn() } },
  useFlow: vi.fn(),
}))

const renderWizard = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>
      <BittensorRegisterWizardProvider>{children}</BittensorRegisterWizardProvider>
    </QueryClientProvider>
  )
  return Object.assign(
    renderHook(() => useBittensorRegisterWizard(), { wrapper }),
    { client }
  )
}

beforeEach(() => {
  network.hashedAccountsEnabled = true
  registration.value = "unregistered"
  registration.hasCheckFailed = false
  registration.isCachedAnswer = false
  registration.unregisteredAddresses = new Set([OTHER_ROTATING])
  nativeToken.existentialDeposit = "0"
})

it("offers to register only once the account is known to be unregistered on the network", async () => {
  registration.value = "unknown"
  const { result, rerender } = renderWizard()
  await waitFor(() => expect(result.current.hasEnoughFunds).toBe(true))

  expect(result.current.canRegister).toBe(false)

  registration.value = "registered"
  rerender()
  expect(result.current.canRegister).toBe(false)

  registration.value = "unregistered"
  rerender()
  expect(result.current.canRegister).toBe(true)
})

it("turns register off while the account's registration check fails to refresh", async () => {
  const { result, rerender } = renderWizard()
  await waitFor(() => expect(result.current.canRegister).toBe(true))

  registration.hasCheckFailed = true
  rerender()
  expect(result.current.canRegister).toBe(false)

  registration.hasCheckFailed = false
  rerender()
  expect(result.current.canRegister).toBe(true)
})

it("keeps register off while it checks again a registration answer remembered from earlier", async () => {
  registration.isCachedAnswer = true
  const { result, rerender } = renderWizard()
  await waitFor(() => expect(result.current.hasEnoughFunds).toBe(true))

  expect(result.current.canRegister).toBe(false)

  registration.isCachedAnswer = false
  rerender()
  expect(result.current.canRegister).toBe(true)
})

it("keeps register on while the network's registration flag fails to refresh", async () => {
  const { result, client } = renderWizard()
  await waitFor(() => expect(result.current.payload).toBeDefined())

  network.hashedAccountsEnabled = new Error("rpc down")
  await act(() => client.refetchQueries({ queryKey: ["bittensorHashedAccountsEnabled"] }))
  await waitFor(() => expect(client.isFetching()).toBe(0))

  expect(result.current.payload).toBeDefined()
  expect(result.current.isRegistrationClosed).toBe(false)
})

it("treats registrations as open when it cannot read whether the network accepts them", async () => {
  network.hashedAccountsEnabled = new Error("rpc down")
  const { result } = renderWizard()

  await waitFor(() => expect(result.current.payload).toBeDefined())
  expect(result.current.isRegistrationClosed).toBe(false)
})

it("offers no registration to sign while the network has hashed accounts switched off", async () => {
  network.hashedAccountsEnabled = false
  const { result } = renderWizard()

  await waitFor(() => expect(result.current.isRegistrationClosed).toBe(true))
  await waitFor(() => expect(result.current.isLoadingPayload).toBe(false))
  expect(result.current.payload).toBeUndefined()
})

it("keeps register on while it reads again a flag it could never read", async () => {
  network.hashedAccountsEnabled = new Error("rpc down")
  const { result, client } = renderWizard()
  await waitFor(() => expect(result.current.payload).toBeDefined())

  network.hashedAccountsEnabled = new Promise<boolean>(() => {})
  act(() => void client.refetchQueries({ queryKey: ["bittensorHashedAccountsEnabled"] }))
  await waitFor(() => expect(client.isFetching()).toBe(1))

  expect(result.current.payload).toBeDefined()
})

it("withdraws the registration once the network switches hashed accounts off", async () => {
  const { result, client } = renderWizard()
  await waitFor(() => expect(result.current.payload).toBeDefined())

  network.hashedAccountsEnabled = false
  await act(() => client.refetchQueries({ queryKey: ["bittensorHashedAccountsEnabled"] }))

  await waitFor(() => expect(result.current.payload).toBeUndefined())
  expect(result.current.isRegistrationClosed).toBe(true)
})

it("withholds funds sufficiency until the new payer's fee estimate arrives", async () => {
  const { result } = renderWizard()
  await waitFor(() => expect(result.current.hasEnoughFunds).toBe(true))

  act(() => result.current.setPayer(BOB))
  await waitFor(() => expect(result.current.payload?.address).toBe(BOB))
  await waitFor(() => expect(bobFee.resolve).not.toBeNull())

  expect(result.current.feeEstimate).toBeUndefined()
  expect(result.current.isLoadingFeeEstimate).toBe(true)
  expect(result.current.hasEnoughFunds).toBeNull()

  await act(async () => bobFee.resolve?.(BOB_FEE))
  await waitFor(() => expect(result.current.feeEstimate).toBe(BOB_FEE))
  expect(result.current.hasEnoughFunds).toBe(false)
})

it("keeps the existential deposit in the paying account after the deposit and the fee", async () => {
  const spareAfterRegistration = BALANCES[ALICE] - DEPOSIT - ALICE_FEE

  nativeToken.existentialDeposit = String(spareAfterRegistration + 1n)
  const short = renderWizard()
  await waitFor(() => expect(short.result.current.feeEstimate).toBe(ALICE_FEE))
  expect(short.result.current.hasEnoughFunds).toBe(false)
  short.unmount()

  nativeToken.existentialDeposit = String(spareAfterRegistration)
  const { result } = renderWizard()
  await waitFor(() => expect(result.current.feeEstimate).toBe(ALICE_FEE))
  expect(result.current.hasEnoughFunds).toBe(true)
})

it("offers as payers only accounts that can pay on the network", async () => {
  const { result } = renderWizard()

  expect(result.current.payers.map((payer) => payer.address)).toEqual([ALICE, BOB])
  await waitFor(() => expect(result.current.payer?.address).toBe(ALICE))
})

it("offers another rotating account as payer once it is registered on the network", async () => {
  registration.unregisteredAddresses = new Set()
  const { result } = renderWizard()

  expect(result.current.payers.map((payer) => payer.address)).toEqual([ALICE, BOB, OTHER_ROTATING])
  await waitFor(() => expect(result.current.payer?.address).toBe(OTHER_ROTATING))
})
