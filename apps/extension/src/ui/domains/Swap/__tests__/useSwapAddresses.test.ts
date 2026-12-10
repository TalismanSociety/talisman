import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Module mocks ──────────────────────────────────────────────────

const mockUseAccounts = vi.fn()
vi.mock("@ui/state/accounts", () => ({
  useAccounts: (...args: unknown[]) => mockUseAccounts(...args),
}))

const mockUseBalances = vi.fn()
vi.mock("@ui/state/balances", () => ({
  useBalances: () => mockUseBalances(),
}))

const mockUseToken = vi.fn()
const mockUseNetworkById = vi.fn()
vi.mock("@ui/state/chaindata", () => ({
  useNetworkById: (...args: unknown[]) => mockUseNetworkById(...args),
  useToken: (...args: unknown[]) => mockUseToken(...args),
}))

/** Returns a realistic mock: EVM accounts for ethereum networks, substrate for polkadot */
const mockIsAccountCompatibleWithNetwork = vi.fn(
  (network: { platform: string }, account: { address: string }) => {
    if (network.platform === "ethereum") return account.address.startsWith("0x")
    if (network.platform === "polkadot") return !account.address.startsWith("0x")
    return false
  }
)
vi.mock("@core/domains/accounts/helpers", () => ({
  isAccountCompatibleWithNetwork: (network: { platform: string }, account: { address: string }) =>
    mockIsAccountCompatibleWithNetwork(network, account),
  isAddressCompatibleWithNetwork: vi.fn(() => true),
  isKnownAddressCompatibleWithNetwork: (
    network: { platform: string },
    address: string,
    accounts: { address: string }[]
  ) => {
    const account = accounts.find(
      (candidate) => candidate.address.toLowerCase() === address.toLowerCase()
    )
    return account ? mockIsAccountCompatibleWithNetwork(network, account) : true
  },
}))

vi.mock("@core/domains/keyring/exports", () => ({
  isAccountAddressEthereum: vi.fn((a: { address: string }) => a?.address?.startsWith("0x")),
  isAccountAddressSs58: vi.fn(
    (a: { address: string }) => a != null && !a.address?.startsWith("0x")
  ),
  isAccountPlatformEthereum: vi.fn((a: { address: string } | null) => a?.address?.startsWith("0x")),
  isAccountPlatformPolkadot: vi.fn(
    (a: { address: string } | null) => a != null && !a.address?.startsWith("0x")
  ),
  isAccountPlatformSolana: vi.fn(() => false),
}))

vi.mock("@talismn/crypto", () => ({
  isAddressEqual: vi.fn(
    (a: string | undefined, b: string | undefined) => a?.toLowerCase() === b?.toLowerCase()
  ),
  isSolanaAddress: vi.fn(() => false),
}))

const mockUnregisteredRotatingAddresses = vi.fn(
  (_accounts: { address: string }[]): Set<string> => new Set()
)
const mockRegistrationCheck = vi.fn((_account?: { address: string } | null) => ({
  registration: "not-needed",
  hasCheckFailed: false,
  isCachedAnswer: false,
}))
vi.mock("@ui/domains/Account/BittensorRegistration/useBittensorRegistration", () => ({
  useBittensorRegistrationCheck: (account?: { address: string } | null) =>
    mockRegistrationCheck(account),
  useUnregisteredRotatingAddresses: (accounts: { address: string }[]) =>
    mockUnregisteredRotatingAddresses(accounts),
}))

// ── Import after mocks ────────────────────────────────────────────

import { useSwapAddresses } from "../hooks/useSwapAddresses"

// ── Test fixtures ─────────────────────────────────────────────────

const ETH_ACCOUNT_A = {
  type: "keypair" as const,
  address: "0xAAA",
  name: "Eth A",
  createdAt: 0,
  isPortfolio: false,
}
const ETH_ACCOUNT_B = {
  type: "keypair" as const,
  address: "0xBBB",
  name: "Eth B",
  createdAt: 0,
  isPortfolio: false,
}
const SUB_ACCOUNT_A = {
  type: "keypair" as const,
  address: "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY",
  name: "Sub A",
  createdAt: 0,
  isPortfolio: false,
}
const SUB_ACCOUNT_B = {
  type: "keypair" as const,
  address: "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty",
  name: "Sub B",
  createdAt: 0,
  isPortfolio: false,
}

const ALL_ACCOUNTS = [ETH_ACCOUNT_A, ETH_ACCOUNT_B, SUB_ACCOUNT_A, SUB_ACCOUNT_B]

/** Mock token data returned by useToken for different token types */
function mockTokenForId(tokenId: string | undefined) {
  if (!tokenId) return null
  if (tokenId === "evm-token" || tokenId === "evm-token-2")
    return { id: tokenId, platform: "ethereum", type: "evm-native", networkId: "1" }
  if (tokenId === "sub-token")
    return { id: tokenId, platform: "polkadot", type: "substrate-native", networkId: "polkadot" }
  return null
}

/** Mock network data returned by useNetworkById */
function mockNetworkForId(networkId: string | undefined) {
  if (!networkId) return null
  if (networkId === "1") return { id: "1", platform: "ethereum" }
  if (networkId === "polkadot") return { id: "polkadot", platform: "polkadot" }
  return null
}

/**
 * Creates a mock Balances object.
 * @param balanceMap Maps address → tokenId → transferable planck value
 */
function createMockBalances(balanceMap: Record<string, Record<string, bigint>>) {
  return {
    find: ({ address, tokenId }: { address?: string; tokenId?: string }) => {
      const planck = address && tokenId ? (balanceMap[address]?.[tokenId] ?? undefined) : undefined
      const entry = planck !== undefined ? [{ transferable: { planck } }] : []
      return { each: entry, sorted: entry }
    },
  }
}

// ── Helpers ────────────────────────────────────────────────────────

type HookProps = Parameters<typeof useSwapAddresses>[0]

function defaultProps(
  overrides: Partial<HookProps> & {
    setFromAddress?: ReturnType<typeof vi.fn>
    setToAddress?: ReturnType<typeof vi.fn>
  } = {}
): HookProps {
  return {
    fromAddress: null,
    setFromAddress: overrides.setFromAddress ?? vi.fn(),
    toAddress: null,
    setToAddress: overrides.setToAddress ?? vi.fn(),
    fromTokenId: null,
    toTokenId: null,
    ...overrides,
  }
}

// ── Tests ──────────────────────────────────────────────────────────

describe("useSwapAddresses — auto-select from address", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAccounts.mockImplementation(() => ALL_ACCOUNTS)
    mockUseBalances.mockReturnValue(createMockBalances({}))
    mockUseToken.mockImplementation(mockTokenForId)
    mockUseNetworkById.mockImplementation(mockNetworkForId)
    mockIsAccountCompatibleWithNetwork.mockImplementation(
      (network: { platform: string }, account: { address: string }) => {
        if (network.platform === "ethereum") return account.address.startsWith("0x")
        if (network.platform === "polkadot") return !account.address.startsWith("0x")
        return false
      }
    )
  })

  it("does nothing when fromTokenId is null", () => {
    const setFromAddress = vi.fn()
    renderHook(() => useSwapAddresses(defaultProps({ setFromAddress })))
    expect(setFromAddress).not.toHaveBeenCalled()
  })

  it("selects the EVM account with the largest balance", () => {
    mockUseBalances.mockReturnValue(
      createMockBalances({
        "0xAAA": { "evm-token": 100n },
        "0xBBB": { "evm-token": 500n },
      })
    )

    const setFromAddress = vi.fn()
    renderHook(() => useSwapAddresses(defaultProps({ fromTokenId: "evm-token", setFromAddress })))

    expect(setFromAddress).toHaveBeenCalledWith("0xBBB")
  })

  it("selects the Substrate account with the largest balance", () => {
    mockUseBalances.mockReturnValue(
      createMockBalances({
        [SUB_ACCOUNT_A.address]: { "sub-token": 200n },
        [SUB_ACCOUNT_B.address]: { "sub-token": 800n },
      })
    )

    const setFromAddress = vi.fn()
    renderHook(() => useSwapAddresses(defaultProps({ fromTokenId: "sub-token", setFromAddress })))

    expect(setFromAddress).toHaveBeenCalledWith(SUB_ACCOUNT_B.address)
  })

  it("falls back to first account when all balances are zero", () => {
    mockUseBalances.mockReturnValue(createMockBalances({}))

    const setFromAddress = vi.fn()
    renderHook(() => useSwapAddresses(defaultProps({ fromTokenId: "evm-token", setFromAddress })))

    // First EVM account is selected (all tied at 0n)
    expect(setFromAddress).toHaveBeenCalledWith("0xAAA")
  })

  it("does not auto-select after user manually picks an account", () => {
    mockUseBalances.mockReturnValue(
      createMockBalances({
        "0xAAA": { "evm-token": 100n },
        "0xBBB": { "evm-token": 500n },
      })
    )

    const setFromAddress = vi.fn()
    const setToAddress = vi.fn()
    const { result, rerender } = renderHook((props: HookProps) => useSwapAddresses(props), {
      initialProps: defaultProps({
        fromTokenId: "evm-token",
        fromAddress: "0xBBB",
        setFromAddress,
        setToAddress,
      }),
    })

    // User manually selects account A via the returned callback
    act(() => {
      result.current.setFromAddress("0xAAA")
    })

    setFromAddress.mockClear()

    // Change to a different token — auto-select should be suppressed
    rerender(
      defaultProps({
        fromTokenId: "evm-token-2",
        fromAddress: "0xAAA",
        setFromAddress,
        setToAddress,
      })
    )

    // Only the raw setFromAddress calls matter (not the ones from setFromAddressWithReset)
    expect(setFromAddress).not.toHaveBeenCalled()
  })

  it("re-enables auto-select after resetFromAddressManuallySet()", () => {
    mockUseBalances.mockReturnValue(
      createMockBalances({
        "0xAAA": { "evm-token": 100n, "evm-token-2": 100n },
        "0xBBB": { "evm-token": 500n, "evm-token-2": 900n },
      })
    )

    const setFromAddress = vi.fn()
    const setToAddress = vi.fn()
    const { result, rerender } = renderHook((props: HookProps) => useSwapAddresses(props), {
      initialProps: defaultProps({
        fromTokenId: "evm-token",
        fromAddress: "0xBBB",
        setFromAddress,
        setToAddress,
      }),
    })

    // User manually selects account A
    act(() => {
      result.current.setFromAddress("0xAAA")
    })

    // Reset the manual flag
    act(() => {
      result.current.resetFromAddressManuallySet()
    })

    setFromAddress.mockClear()

    // Change token — auto-select should now fire again
    rerender(
      defaultProps({
        fromTokenId: "evm-token-2",
        fromAddress: "0xAAA",
        setFromAddress,
        setToAddress,
      })
    )

    // Should auto-select 0xBBB (highest balance for evm-token-2)
    expect(setFromAddress).toHaveBeenCalledWith("0xBBB")
  })
})

describe("useSwapAddresses — recipients that must register first", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAccounts.mockImplementation(() => ALL_ACCOUNTS)
    mockUseBalances.mockReturnValue(createMockBalances({}))
    mockUseToken.mockImplementation(mockTokenForId)
    mockUseNetworkById.mockImplementation(mockNetworkForId)
    mockUnregisteredRotatingAddresses.mockImplementation(() => new Set([SUB_ACCOUNT_A.address]))
    mockRegistrationCheck.mockImplementation((account) => ({
      registration: account?.address === SUB_ACCOUNT_A.address ? "unregistered" : "not-needed",
      hasCheckFailed: false,
      isCachedAnswer: false,
    }))
  })

  it("asks about registration only for accounts that can use the destination network", () => {
    renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: ETH_ACCOUNT_A.address,
          fromTokenId: "evm-token",
          toTokenId: "evm-token",
        })
      )
    )
    const asked = mockUnregisteredRotatingAddresses.mock.calls.flatMap(([accounts]) =>
      accounts.map((account) => account.address)
    )
    expect(asked).not.toContain(SUB_ACCOUNT_A.address)
    expect(asked).not.toContain(SUB_ACCOUNT_B.address)
  })

  it("does not fill in a sender that is unregistered on the destination network", () => {
    const setToAddress = vi.fn()
    renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: SUB_ACCOUNT_A.address,
          fromTokenId: "sub-token",
          toTokenId: "sub-token",
          setToAddress,
        })
      )
    )
    expect(setToAddress).toHaveBeenLastCalledWith(null)
  })

  it("drops a recipient that is unregistered on the destination network", () => {
    const setToAddress = vi.fn()
    renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: SUB_ACCOUNT_B.address,
          toAddress: SUB_ACCOUNT_A.address,
          fromTokenId: "sub-token",
          toTokenId: "sub-token",
          setToAddress,
        })
      )
    )
    expect(setToAddress).toHaveBeenLastCalledWith(SUB_ACCOUNT_B.address)
  })

  it("keeps a recipient while a remembered unregistered answer is checked again", () => {
    mockRegistrationCheck.mockImplementation(() => ({
      registration: "unregistered",
      hasCheckFailed: false,
      isCachedAnswer: true,
    }))
    const setToAddress = vi.fn()
    const { result } = renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: SUB_ACCOUNT_B.address,
          toAddress: SUB_ACCOUNT_A.address,
          fromTokenId: "sub-token",
          toTokenId: "sub-token",
          setToAddress,
        })
      )
    )
    expect(setToAddress).not.toHaveBeenCalled()
    expect(result.current.toRegistrationCheck.registration).toBe("unknown")
  })

  it("keeps a recipient while its registration on the destination network is unknown", () => {
    mockRegistrationCheck.mockImplementation(() => ({
      registration: "unknown",
      hasCheckFailed: false,
      isCachedAnswer: false,
    }))
    const setToAddress = vi.fn()
    const { result } = renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: SUB_ACCOUNT_B.address,
          toAddress: SUB_ACCOUNT_A.address,
          fromTokenId: "sub-token",
          toTokenId: "sub-token",
          setToAddress,
        })
      )
    )
    expect(setToAddress).not.toHaveBeenCalled()
    expect(result.current.toRegistrationCheck.registration).toBe("unknown")
  })
})

describe("useSwapAddresses — wallet accounts the network can't use", () => {
  const BITTENSOR_ONLY_ACCOUNT = {
    type: "keypair" as const,
    address: "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps",
    name: "Bittensor only",
    createdAt: 0,
    isPortfolio: false,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAccounts.mockImplementation(() => [...ALL_ACCOUNTS, BITTENSOR_ONLY_ACCOUNT])
    mockUseBalances.mockReturnValue(createMockBalances({}))
    mockUseToken.mockImplementation(mockTokenForId)
    mockUseNetworkById.mockImplementation(mockNetworkForId)
    mockUnregisteredRotatingAddresses.mockImplementation(() => new Set())
    mockRegistrationCheck.mockImplementation(() => ({
      registration: "not-needed",
      hasCheckFailed: false,
      isCachedAnswer: false,
    }))
    mockIsAccountCompatibleWithNetwork.mockImplementation(
      (network: { platform: string }, account: { address: string }) => {
        if (account.address === BITTENSOR_ONLY_ACCOUNT.address) return false
        if (network.platform === "ethereum") return account.address.startsWith("0x")
        if (network.platform === "polkadot") return !account.address.startsWith("0x")
        return false
      }
    )
  })

  it("replaces a recipient the destination network can't use", () => {
    const setToAddress = vi.fn()
    renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: SUB_ACCOUNT_B.address,
          toAddress: BITTENSOR_ONLY_ACCOUNT.address,
          fromTokenId: "sub-token",
          toTokenId: "sub-token",
          setToAddress,
        })
      )
    )
    expect(setToAddress).toHaveBeenLastCalledWith(SUB_ACCOUNT_B.address)
  })

  it("clears a sender the source network can't use", () => {
    const setFromAddress = vi.fn()
    renderHook(() =>
      useSwapAddresses(
        defaultProps({
          fromAddress: BITTENSOR_ONLY_ACCOUNT.address,
          fromTokenId: "sub-token",
          setFromAddress,
        })
      )
    )
    expect(setFromAddress).toHaveBeenCalledWith(null)
  })
})
