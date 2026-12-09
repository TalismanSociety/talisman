import { activeNetworksStore, isNetworkActive } from "@core/domains/chaindata/store.activeNetworks"
import type { Network } from "@talismn/chaindata-provider"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { settleTransitions } from "../../../../../../tests/settleTransitions"

import { NetworksList } from "./NetworksList"

const mocks = vi.hoisted(() => ({
  networks: [] as Network[],
  activeState: {} as Record<string, boolean>,
  queryCache: new Map<string, Network[]>(),
  track: vi.fn(),
}))

vi.mock("@ui/state/chaindata", () => ({
  useActiveNetworksState: () => mocks.activeState,
  useNetworks: (options?: {
    platform?: string
    activeOnly?: boolean
    includeTestnets?: boolean
  }) => {
    const platform = options?.platform ?? "all"
    const activeOnly = options?.activeOnly ?? false
    const includeTestnets = options?.includeTestnets ?? true
    const key = `${platform}:${activeOnly}:${includeTestnets}`
    if (!mocks.queryCache.has(key))
      mocks.queryCache.set(
        key,
        mocks.networks
          .filter((n) => platform === "all" || n.platform === platform)
          .filter((n) => includeTestnets || !n.isTestnet)
          .filter((n) => !activeOnly || isNetworkActive(n, mocks.activeState))
      )
    return mocks.queryCache.get(key)
  },
}))
vi.mock("@ui/state/balances", () => {
  const balances = { find: () => ({ sum: { planck: { total: 0n } } }) }
  return { useBalances: () => balances, useIsBalanceInitializing: () => false }
})
vi.mock("@ui/state/remoteConfig", () => {
  const remoteConfig = { recommendedNetworks: [] }
  return { useRemoteConfig: () => remoteConfig }
})
vi.mock("@ui/api/track", () => ({ track: mocks.track }))
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@ui/domains/Networks/NetworkLogo", () => ({ NetworkLogo: () => null }))
vi.mock("@ui/domains/Networks/NetworkName", () => ({ NetworkName: () => null }))
vi.mock("@ui/domains/Networks/NetworkType", () => ({ NetworkType: () => null }))

const network = (
  id: string,
  platform: "polkadot" | "ethereum",
  isDefault: boolean,
  isTestnet = false
) => ({ id, name: id, platform, isDefault, isTestnet, nativeTokenId: `${id}:native` }) as Network

const setup = async (activeState: Record<string, boolean>) => {
  mocks.activeState = activeState
  mocks.queryCache.clear()
  await activeNetworksStore.replace(activeState)
  render(<NetworksList platform="polkadot" activeOnly={false} />)
}

const click = async (element: HTMLElement) => {
  act(() => {
    fireEvent.click(element)
  })
  await settleTransitions()
}

describe("NetworksList bulk actions", () => {
  beforeEach(() => {
    mocks.track.mockClear()
    mocks.networks = [
      network("on-by-default", "polkadot", true),
      network("turned-on", "polkadot", false),
      network("turned-off-default", "polkadot", true),
      network("undecided", "polkadot", false),
      network("undecided-testnet", "polkadot", false, true),
      network("other-platform", "ethereum", false),
    ]
  })

  afterEach(cleanup)

  it("keeps every network in scope off after Deactivate all, counting only those that were on", async () => {
    await setup({ "turned-on": true, "turned-off-default": false })

    await click(screen.getByRole("button", { name: "Deactivate all" }))
    await click(screen.getByTestId("network-list-deactivate-confirm-button"))

    await vi.waitFor(async () =>
      expect(await activeNetworksStore.get()).toEqual({
        "on-by-default": false,
        "turned-on": false,
        "turned-off-default": false,
        undecided: false,
        "undecided-testnet": false,
      })
    )
    expect(mocks.track).toHaveBeenCalledWith("networks_deactivated", {
      count: 2,
      unused_only: false,
    })
  })

  it("counts only the networks whose state changes on Reset", async () => {
    await setup({
      "turned-on": true,
      "turned-off-default": false,
      undecided: false,
      "other-platform": true,
    })

    await click(screen.getByRole("button", { name: "Reset" }))
    const [, confirmReset] = screen.getAllByRole("button", { name: "Reset" })
    await click(confirmReset)

    await vi.waitFor(async () =>
      expect(await activeNetworksStore.get()).toEqual({ "other-platform": true })
    )
    expect(mocks.track).toHaveBeenCalledWith("networks_reset", { count: 2 })
  })
})
