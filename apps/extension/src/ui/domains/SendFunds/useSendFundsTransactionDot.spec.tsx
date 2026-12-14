import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { parseReceivingAddress } from "./receivingAddress"
import { useSendFundsTransactionDot } from "./useSendFundsTransactionDot"

const DEPOSIT = 200_000_000n
const EXISTENTIAL_DEPOSIT = 500n
const COMMITMENT = `0x${"07".repeat(32)}`

const state = vi.hoisted(() => ({
  transferable: 0n,
  record: null as unknown,
  enabled: true,
  tokenType: "substrate-native",
}))

vi.mock("@common/log", () => ({ log: { debug: vi.fn(), error: vi.fn() } }))
vi.mock("@ui/api", () => ({ api: {} }))
vi.mock("@talismn/balances", () => ({
  BALANCE_MODULES: [
    {
      type: "substrate-native",
      platform: "polkadot",
      getTransferCallData: async ({ value, type }: { value: string; type: string }) =>
        JSON.stringify({ value, type }),
    },
  ],
}))
vi.mock("@ui/state/balances", () => ({
  useBalance: () => ({ transferable: { planck: state.transferable } }),
}))
vi.mock("@ui/state/chaindata", () => ({
  useToken: () => ({
    id: "tao",
    platform: "polkadot",
    type: state.tokenType,
    networkId: "bittensor-testnet",
    existentialDeposit: String(EXISTENTIAL_DEPOSIT),
  }),
  useNetworkById: () => ({ id: "bittensor-testnet", platform: "polkadot", nativeTokenId: "tao" }),
}))
vi.mock("@ui/hooks/sapi/useBlockTimeMs", () => ({ useBlockTimeMs: () => null }))

type FakePayload = { method: string; args: string }

const sapi = {
  id: "bittensor-testnet::subtensor::498",
  chain: { metadataRpc: "0x" },
  hasConstant: () => true,
  getConstant: () => DEPOSIT,
  getStorage: async (pallet: string, entry: string) => {
    if (pallet === "AdminUtils") return state.enabled
    if (entry === "Accounts") return state.record
    return null
  },
  getDecodedCallFromPayload: (callData: string) => {
    const { value, type } = JSON.parse(callData)
    return { pallet: "Balances", method: `transfer_${type}`, args: { value } }
  },
  getDecodedCall: (pallet: string, method: string, args: unknown) => ({ pallet, method, args }),
  getExtrinsicPayload: (pallet: string, method: string, args: unknown) => ({
    payload: {
      pallet,
      method,
      args: JSON.stringify(args, (_, v) => (typeof v === "bigint" ? String(v) : v)),
      blockNumber: "0x1",
    },
  }),
  getFeeEstimate: async (payload: FakePayload) => BigInt(1_000_000 + payload.args.length),
}
vi.mock("@ui/hooks/sapi/useScaleApi", () => ({ useScaleApi: () => ({ data: sapi }) }))
vi.mock("./hooks/useSubstrateDryRun", () => ({ useSubstrateDryRun: () => ({}) }))
vi.mock("./hooks/useTip", () => ({ useTip: () => ({ data: "0", isLoading: false }) }))
vi.mock("./useFeeToken", () => ({ useFeeToken: () => null }))

const recipient = parseReceivingAddress(
  "tao_AQEHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2_GKIFP7N0l"
)
if (!recipient) throw new Error("reference receiving address must parse")

const describeCalls = (payload: unknown) => {
  if (!payload) return null
  const { method, args } = payload as FakePayload
  const { calls } = JSON.parse(args) as {
    calls: { method: string; args: { value?: string } }[]
  }
  if (method !== "batch_all") return method
  return calls.map((call) => `${call.method}${call.args.value ? `(${call.args.value})` : ""}`)
}

const render = ({ sendMax = false, value = "1000" } = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const hook = renderHook(
    ({ isLocked }: { isLocked: boolean }) =>
      useSendFundsTransactionDot({
        tokenId: "tao",
        from: "sender",
        to: recipient.address,
        receivingRecipient: recipient,
        value,
        sendMax,
        allowReap: false,
        isLocked,
      }),
    {
      initialProps: { isLocked: false },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }
  )
  const refetchRegistration = () =>
    act(() => client.refetchQueries({ queryKey: ["recipientRegistration"] }))
  return { ...hook, refetchRegistration }
}

const registered = () => {
  state.record = {
    descriptor: { version: 1, scheme: { type: "Sr25519" }, initial_commitment: COMMITMENT },
  }
}

beforeEach(() => {
  state.transferable = 1_000_000_000n
  state.record = null
  state.enabled = true
  state.tokenType = "substrate-native"
})

describe("sending another token to a receiving address", () => {
  it("refuses at once without quoting a deposit", async () => {
    state.tokenType = "substrate-dtao"
    const { result } = render()

    await waitFor(() =>
      expect(String(result.current?.error)).toContain("Only TAO can be sent to a receiving address")
    )
    expect(result.current?.registrationDeposit).toBeNull()
    expect(result.current?.payload).toBeUndefined()
  })
})

describe("sending to an unregistered receiving address", () => {
  it("registers it and sends exactly the quoted Max", async () => {
    const { result } = render({ sendMax: true })

    await waitFor(() => expect(result.current?.payload).toBeTruthy())
    const { maxAmount, estimatedFee } = result.current ?? {}
    expect(BigInt(maxAmount ?? 0)).toBe(
      state.transferable - BigInt(estimatedFee ?? 0) - DEPOSIT - EXISTENTIAL_DEPOSIT
    )
    expect(describeCalls(result.current?.payload)).toEqual([
      "check_registration_deposit",
      "register",
      `transfer_keep-alive(${maxAmount})`,
    ])
  })

  it("builds nothing when Max leaves nothing to send", async () => {
    state.transferable = DEPOSIT
    const { result } = render({ sendMax: true })

    await waitFor(() => expect(result.current?.maxAmount).toBe("0"))
    expect(result.current?.payload).toBeUndefined()
  })

  it("keeps showing the deposit while the batch is out for signing", async () => {
    const { result, rerender, refetchRegistration } = render()
    await waitFor(() => expect(result.current?.registrationDeposit).toBe(DEPOSIT))

    rerender({ isLocked: true })
    registered()
    await refetchRegistration()

    expect(result.current?.registrationDeposit).toBe(DEPOSIT)
  })
})

describe("sending to a registered receiving address", () => {
  beforeEach(registered)

  it("checks the registration in the same transaction", async () => {
    const { result } = render()

    await waitFor(() =>
      expect(describeCalls(result.current?.payload)).toEqual([
        "check_registered",
        "transfer_keep-alive(1000)",
      ])
    )
  })

  it("stops when the network switches receiving addresses off", async () => {
    const { result, refetchRegistration } = render()
    await waitFor(() => expect(result.current?.payload).toBeTruthy())

    state.enabled = false
    await refetchRegistration()

    await waitFor(() => expect(result.current?.payload).toBeUndefined())
    expect(String(result.current?.error)).toContain(
      "doesn't accept transfers to receiving addresses"
    )
  })
})
