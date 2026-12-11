import type { Account } from "@core/domains/keyring/exports"
import type { SubNativeToken } from "@talismn/chaindata-provider"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { expect, it, vi } from "vitest"

import { useRampsForm } from "./useRampsForm"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const REGISTERED = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
const UNREGISTERED = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"

const rotating = (address: string, name: string): Account => ({
  type: "keypair",
  curve: "bittensor-mldsa65-rotating",
  address,
  name,
  createdAt: 0,
  pqDescriptor: `0x0204${"11".repeat(64)}`,
})

const ACCOUNTS: Account[] = [
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 1 },
  rotating(REGISTERED, "Registered"),
  rotating(UNREGISTERED, "Unregistered"),
]

const TAO: SubNativeToken = {
  id: "bittensor:substrate-native",
  networkId: "bittensor",
  platform: "polkadot",
  type: "substrate-native",
  symbol: "TAO",
  decimals: 9,
  existentialDeposit: "500",
}

vi.mock("@ui/api", () => ({
  api: {
    subSend: async (_networkId: string, method: string, params: string[]) =>
      method === "chain_getFinalizedHead" ? "0x01" : params[0] === REGISTERED ? "0x02" : null,
  },
}))
vi.mock("@ui/domains/Account/BittensorRegistration/registrationStorageKey", () => ({
  getBittensorPqRegistrationStorageKey: (address: string) => address,
}))
vi.mock("@ui/state/accounts", () => ({ useAccounts: () => ACCOUNTS }))
vi.mock("@ui/state/bittensor", () => ({ useBittensorNetworkIds: () => ["bittensor"] }))
vi.mock("@ui/state/chaindata", () => ({
  useToken: () => TAO,
  useNetworkById: () => ({ id: "bittensor", platform: "polkadot", account: "*25519" }),
  getToken$: vi.fn(),
  getNetworkById$: vi.fn(),
}))
vi.mock("@ui/hooks/useSpecificTokenRates", () => ({ useSpecificTokenRates: () => ({}) }))
vi.mock("@ui/components/Notifications", () => ({ notify: vi.fn() }))
vi.mock("@ui/hooks/analytics/flows", () => ({ flows: {} }))

const QUOTES: never[] = []

it("offers as receivers only rotating accounts registered on the token's network", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const { result } = renderHook(
    () =>
      useRampsForm(
        { currencyCode: "USD", tokenId: TAO.id },
        {
          direction: "buy",
          useTokens: () => ({ tokens: [TAO] }),
          useCurrencies: () => ({ currencies: [] }),
          useQuotes: () => QUOTES,
        }
      ),
    { wrapper }
  )

  await waitFor(() =>
    expect(result.current.accounts.map((account) => account.address)).toEqual([ALICE, REGISTERED])
  )
})
