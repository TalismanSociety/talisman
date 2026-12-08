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

/** a deposit on a key the account owns */
const DEPOSIT = {
  type: "free",
  label: `gamma-deposit:${HOTKEY}`,
  amount: "154770370",
  meta: { type: "gamma-deposit", hotkey: HOTKEY, spendable: "154770370", dailySpendCap: null },
}
/** a deposit on a key linked to no account: lent */
const LENT = {
  type: "reserved",
  label: "gamma-deposit:5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F",
  amount: "200000000",
  meta: {
    type: "gamma-deposit",
    hotkey: "5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F",
    spendable: "200000000",
    dailySpendCap: null,
  },
}
/** gamma a coldkey outside the wallet funded on the account's own key */
const BORROWED = {
  type: "extra",
  label: "gamma-borrowed:5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6",
  amount: "200000000",
  meta: {
    type: "gamma-borrowed",
    lender: "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6",
    spendable: "200000000",
    dailySpendCap: null,
  },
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
    ["held gamma alone as available", [HELD], ["Locked0 بSN53A$0.00", "Available0.3 بSN53A$0.45"]],
    [
      "an own deposit as available beside held gamma",
      [DEPOSIT, HELD],
      ["Locked0 بSN53A$0.00", "Available0.4548 بSN53A$0.68"],
    ],
    [
      "a lent deposit as locked and an own one as available",
      [DEPOSIT, LENT],
      ["Locked0.2 بSN53A$0.30", "Available0.1548 بSN53A$0.23"],
    ],
    [
      "an own deposit, leaving borrowed gamma out of every total",
      [DEPOSIT, BORROWED],
      ["Locked0 بSN53A$0.00", "Available0.1548 بSN53A$0.23"],
    ],
    [
      "zero totals for a borrower, as the lender's page shows a header",
      [BORROWED],
      ["Locked0 بSN53A$0.00", "Available0 بSN53A$0.00"],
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
