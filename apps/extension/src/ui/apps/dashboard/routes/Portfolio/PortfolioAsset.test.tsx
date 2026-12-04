import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { Network, SubGammaToken } from "@talismn/chaindata-provider"
import type { TokenRates } from "@talismn/token-rates"
import { render, screen, waitFor } from "@testing-library/react"
import { Routes } from "@ui/components/Routes"
import { MemoryRouter, Route } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

import { PortfolioAsset } from "./PortfolioAsset"

const ADDRESS = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const HOTKEY = "5ExmGpYdT5fK5TAuj3FtGRzKz8ff7BnMjBGudMe3mxUokHns"

const network = { id: "bittensor", name: "Bittensor", platform: "polkadot" } as Network

const token: SubGammaToken = {
  id: "bittensor:substrate-gamma:53",
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 53,
  symbol: "بSN53",
  name: "SN53 credits",
  decimals: 9,
  isDefault: true,
  isTransferable: false,
}

const DEPOSIT = {
  type: "reserved",
  label: `gamma-deposit:${HOTKEY}`,
  amount: "154770370",
  meta: { type: "gamma-deposit", hotkey: HOTKEY, spendable: "154770370", dailySpendCap: null },
}
/** gamma the account holds at no key */
const HELD = { type: "free", label: "free", amount: "300000000" }

const portfolio = vi.hoisted(() => ({ allBalances: undefined as unknown }))

vi.mock("@ui/state/portfolio", () => ({ usePortfolioBalances: () => portfolio }))
vi.mock("@ui/state/chaindata", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNetworkById: () => network,
  useTokensMap: () => ({ [token.id]: token }),
  useNetworksMapById: () => ({ [network.id]: network }),
}))
vi.mock("@ui/state/settings", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSelectedCurrency: () => "aud",
  useSettingValue: () => false,
}))
vi.mock("@ui/hooks/useToggleCurrency", () => ({ useToggleCurrency: () => () => {} }))
vi.mock("@ui/domains/Portfolio/useDisplayBalances", () => ({
  useDisplayBalances: (balances: Balances) => balances,
}))
vi.mock("@ui/domains/Portfolio/AssetDetails", () => ({ DashboardAssetDetails: () => null }))
vi.mock("@ui/domains/Portfolio/AssetDetails/useAssetDetails", () => ({
  useAssetDetails: () => ({ tokenIds: [] }),
}))
vi.mock("@ui/domains/Portfolio/usePortfolioNavigation", () => ({
  usePortfolioNavigation: () => ({ selectedAccount: undefined }),
}))
vi.mock("@ui/hooks/useSendFundsPopup", () => ({
  useSendFundsPopup: () => ({ canSendFunds: false, openSendFundsPopup: () => {} }),
}))
vi.mock("@ui/domains/Portfolio/AssetDetails/BittensorConvictionLockToolbarButton", () => ({
  BittensorConvictionLockToolbarButton: () => null,
}))
vi.mock("@ui/domains/Portfolio/AssetDetails/BittensorDashboardToolbarButton", () => ({
  BittensorDashboardToolbarButton: () => null,
}))
vi.mock("@ui/domains/Portfolio/AssetDetails/BittensorSettingsToolbarButton", () => ({
  BittensorSettingsToolbarButton: () => null,
}))
vi.mock("@ui/domains/Portfolio/AssetDetails/BittensorStakeToolbarButton", () => ({
  BittensorStakeToolbarButton: () => null,
}))
vi.mock("@ui/domains/Portfolio/AssetDetails/BittensorUnstakeToolbarButton", () => ({
  BittensorUnstakeToolbarButton: () => null,
}))

const textOf = (element: Element) => element.textContent?.replaceAll("‎", "")

describe("dashboard PortfolioAsset header for gamma credits", () => {
  it.each([
    ["held gamma alone as available", [HELD], ["Credits0 بSN53A$0.00", "Available0.3 بSN53A$0.45"]],
    [
      "held gamma as available beside a deposit as credits",
      [DEPOSIT, HELD],
      ["Credits0.1548 بSN53A$0.23", "Available0.3 بSN53A$0.45"],
    ],
    [
      "a deposit alone as credits, with no available amount",
      [DEPOSIT],
      ["Credits0.1548 بSN53A$0.23", ""],
    ],
  ])("shows %s", async (_, values, cells) => {
    portfolio.allBalances = new Balances([
      new Balance(
        {
          source: "substrate-gamma",
          status: "live",
          networkId: "bittensor",
          address: ADDRESS,
          tokenId: token.id,
          values,
        } as BalanceJson,
        {
          tokens: { [token.id]: token },
          tokenRates: { [token.id]: { aud: { price: 1.5 } } as TokenRates },
        }
      ),
    ])

    render(
      <MemoryRouter initialEntries={["/بSN53"]}>
        <Routes>
          <Route path=":symbol" element={<PortfolioAsset />} />
        </Routes>
      </MemoryRouter>
    )
    const header = screen.getByText("Total Value").closest(".grid")

    await waitFor(() => expect([...(header?.children ?? [])].slice(1).map(textOf)).toEqual(cells))
  })
})
