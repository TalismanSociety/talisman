import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { SubGammaToken } from "@talismn/chaindata-provider"
import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { usePortfolioSymbolBalancesByFilter } from "./usePortfolioSymbolBalances"

const ADDRESS = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const OWN_HOTKEY = "5ExmGpYdT5fK5TAuj3FtGRzKz8ff7BnMjBGudMe3mxUokHns"
const LENT_HOTKEY = "5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F"

const token: SubGammaToken = {
  id: "bittensor:substrate-gamma:51",
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 51,
  symbol: "γSN51",
  name: "SN51 credits",
  decimals: 9,
  isDefault: true,
  isTransferable: false,
}

const deposit = (hotkey: string, amount: string, ownership: "own" | "lent") => ({
  type: "reserved" as const,
  label: `gamma-deposit:${hotkey}`,
  amount,
  meta: { type: "gamma-deposit", ownership, hotkey, spendable: amount, dailySpendCap: null },
})

const display = vi.hoisted(() => ({ balances: undefined as unknown }))

vi.mock("../useDisplayBalances", async () => {
  const { of } = await import("rxjs")
  return { portfolioDisplayBalances$: () => of(display.balances) }
})
vi.mock("@ui/state/settings", async () => {
  const { of } = await import("rxjs")
  return {
    selectedCurrency$: of("usd"),
    getSettingValue$: (key: string) => of(key === "tokensSortBy" ? "total" : false),
  }
})

const groupsOf = (values: ReturnType<typeof deposit>[]) => {
  display.balances = new Balances(
    [
      new Balance({
        source: "substrate-gamma",
        status: "live",
        networkId: "bittensor",
        address: ADDRESS,
        tokenId: token.id,
        values,
      } as BalanceJson),
    ],
    { tokens: { [token.id]: token } }
  )
  const { result, unmount } = renderHook(() => usePortfolioSymbolBalancesByFilter("all"))
  const amounts = (group: [string, Balances][], field: "transferable" | "unavailable") =>
    group.map(([symbol, balances]) => [symbol, balances.each.map((b) => b[field].tokens)])
  const groups = {
    available: amounts(result.current.availableSymbolBalances, "transferable"),
    locked: amounts(result.current.lockedSymbolBalances, "unavailable"),
  }
  unmount()
  return groups
}

describe("popup symbol balances for gamma credits", () => {
  it("puts an account with only its own deposit under Locked", () => {
    expect(groupsOf([deposit(OWN_HOTKEY, "577000000", "own")])).toEqual({
      available: [],
      locked: [["γSN51", ["0.577"]]],
    })
  })

  it("puts both own and lent deposits under Locked", () => {
    expect(
      groupsOf([deposit(OWN_HOTKEY, "577000000", "own"), deposit(LENT_HOTKEY, "737000000", "lent")])
    ).toEqual({
      available: [],
      locked: [["γSN51", ["1.314"]]],
    })
  })
})
