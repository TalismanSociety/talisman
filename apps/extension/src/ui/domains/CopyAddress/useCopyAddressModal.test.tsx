import type { Account } from "@core/domains/keyring/exports"
import { Subscribe } from "@react-rxjs/core"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, expect, it, vi } from "vitest"

import { useCopyAddressModal } from "./useCopyAddressModal"

const FALCON = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"

const ACCOUNTS: Record<string, Account> = {
  [FALCON]: {
    type: "keypair",
    curve: "bittensor-falcon512",
    address: FALCON,
    name: "Falcon",
    createdAt: 0,
  },
  [ALICE]: { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 1 },
}

const NETWORKS = {
  polkadot: { id: "polkadot", platform: "polkadot", account: "*25519", prefix: 0 },
  bittensor: { id: "bittensor", platform: "polkadot", account: "*25519", prefix: 42 },
}

const copyAddress = vi.hoisted(() => vi.fn(async (_address: string) => true))

vi.mock("@ui/util/copyAddress", () => ({ copyAddress }))
vi.mock("@ui/api/track", () => ({ track: vi.fn() }))
vi.mock("@ui/state/accounts", () => ({ useAccountsMap: () => ACCOUNTS }))
vi.mock("@ui/state/chaindata", () => ({ useNetworksMapById: () => NETWORKS }))
const wrapper = ({ children }: { children: ReactNode }) => <Subscribe>{children}</Subscribe>

beforeEach(() => vi.clearAllMocks())

it("asks for a network instead of copying a quantum-resistant account's address for another chain", () => {
  const { result } = renderHook(() => useCopyAddressModal(), { wrapper })

  act(() => result.current.open({ entry: "token_details", address: FALCON, networkId: "polkadot" }))

  expect(copyAddress).not.toHaveBeenCalled()
  expect(result.current.isOpen).toBe(true)
  expect(result.current.inputs).toEqual({
    entry: "token_details",
    address: FALCON,
    networkId: undefined,
  })
})

it("still copies straight away for a network the account can use", () => {
  const { result } = renderHook(() => useCopyAddressModal(), { wrapper })

  act(() => result.current.open({ entry: "token_details", address: ALICE, networkId: "polkadot" }))

  expect(copyAddress).toHaveBeenCalledWith(
    "15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5",
    expect.any(Function)
  )
})
