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
  symbol: "γSN53",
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
vi.mock("@ui/domains/Asset/TokenDisplaySymbol", () => ({ TokenDisplaySymbol: () => "γSN53" }))

const textOf = (element: Element) => element.textContent?.replaceAll("‎", "")

describe("DashboardAssetRow for gamma credits", () => {
  it.each([
    ["held gamma alone as available", [HELD], ["", "0.3 γSN53A$0.45"]],
    [
      "held gamma as available beside a deposit as credits",
      [DEPOSIT, HELD],
      ["0.1548 γSN53A$0.23", "0.3 γSN53A$0.45"],
    ],
    ["a deposit alone as credits, with no available amount", [DEPOSIT], ["0.1548 γSN53A$0.23", ""]],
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
