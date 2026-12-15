import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { Network, SubGammaToken } from "@talismn/chaindata-provider"
import type { TokenRates } from "@talismn/token-rates"
import { render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { DashboardAssetRow } from "./DashboardAssetRow"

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
  type: "reserved",
  label: `gamma-deposit:${HOTKEY}`,
  amount: "154770370",
  meta: {
    type: "gamma-deposit",
    ownership: "own",
    hotkey: HOTKEY,
    spendable: "154770370",
    dailySpendCap: null,
  },
}
/** a deposit on a key linked to no account: lent */
const LENT = {
  type: "reserved",
  label: "gamma-deposit:5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F",
  amount: "200000000",
  meta: {
    type: "gamma-deposit",
    ownership: "lent",
    hotkey: "5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F",
    spendable: "200000000",
    dailySpendCap: null,
  },
}
/** gamma the account holds at no key */
const HELD = { type: "free", label: "free", amount: "300000000" }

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
vi.mock("@ui/hooks/useBalancesStatus", () => ({ useBalancesStatus: () => ({ status: "live" }) }))
vi.mock("@ui/hooks/useNavigateWithQuery", () => ({ useNavigateWithQuery: () => () => {} }))
vi.mock("@ui/domains/Staking/Bond/hooks/useBondButton", () => ({
  useBondButton: () => ({ canBond: false }),
}))
vi.mock("@ui/domains/Staking/Unbond/useUnbondButton", () => ({
  useUnbondButton: () => ({ canUnbond: false }),
}))
vi.mock("@ui/domains/Staking/StakeUnstakeButtons", () => ({ StakeUnstakeButtons: () => null }))
vi.mock("../usePortfolioEarnButton", () => ({
  usePortfolioEarnButton: () => ({ canEarn: false, openEarnModal: () => {} }),
}))
vi.mock("./usePortfolioNetworkIds", () => ({ usePortfolioNetworkIds: () => [] }))
vi.mock("@ui/domains/Asset/AssetPrice", () => ({ AssetPrice: () => null }))
vi.mock("../../Asset/TokenLogo", () => ({ TokenLogo: () => null }))
vi.mock("@ui/domains/Asset/TokenDisplaySymbol", () => ({ TokenDisplaySymbol: () => "بSN53" }))

const textOf = (element: Element) => element.textContent?.replaceAll("‎", "")

describe("DashboardAssetRow for gamma credits", () => {
  it.each([
    ["held gamma alone as available", [HELD], ["", "0.3 بSN53A$0.45"]],
    [
      "an own deposit separately from held gamma",
      [DEPOSIT, HELD],
      ["0.1548 بSN53A$0.23", "0.3 بSN53A$0.45"],
    ],
    ["own and lent deposits together", [DEPOSIT, LENT], ["0.3548 بSN53A$0.53", "0 بSN53A$0.00"]],
  ])("shows %s", async (_, values, cells) => {
    const balances = new Balances([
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

    render(<DashboardAssetRow balances={balances} noCountUp />)
    const row = screen.getByRole("button")

    await waitFor(() => expect([...row.children].slice(1).map(textOf)).toEqual(cells))
  })
})
