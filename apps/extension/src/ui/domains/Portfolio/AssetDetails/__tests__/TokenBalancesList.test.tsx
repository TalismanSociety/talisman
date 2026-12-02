import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { Network, SubGammaToken } from "@talismn/chaindata-provider"
import type { TokenRates } from "@talismn/token-rates"
import { act, render, screen, waitFor } from "@testing-library/react"
import BigNumber from "bignumber.js"
import { describe, expect, it, vi } from "vitest"

import { TokenBalances } from "../DashboardTokenBalances"
import { TokenBalancesDetailRow } from "../DashboardTokenBalances/TokenBalancesDetailRow"
import { PopupTokenBalances } from "../PopupTokenBalances"

const ADDRESS = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const OPEN_HOTKEY = "5ExmGpYdT5fK5TAuj3FtGRzKz8ff7BnMjBGudMe3mxUokHns"
const PAUSED_HOTKEY = "5DbyUgUAG9pNHUUB4QePh7mJmuuUE1aLaFJrvuMpVxJCP5Ck"
const LENT_HOTKEY = "5CPkt5tjuFfQDENcm2PCWz9vc5KesW9b4oRfg8zVNX9vC51F"
const SECOND_ACCOUNT = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"

const network = { id: "bittensor", name: "Bittensor", platform: "polkadot" } as Network

const token: SubGammaToken = {
  id: "bittensor:substrate-gamma:53",
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 53,
  subnetName: "engy",
  symbol: "γSN53",
  name: "SN53 engy credits",
  decimals: 9,
  isDefault: true,
  isTransferable: false,
}

/** `hotkeyOwner` undefined: the owner read did not happen; null: the key is linked to none */
const deposit = (
  hotkey: string,
  balance: string,
  spendable: string,
  dailySpendCap: string | null,
  hotkeyOwner?: string | null
) => ({
  type: "reserved",
  label: `gamma-deposit:${hotkey}`,
  amount: balance,
  meta: {
    type: "gamma-deposit",
    hotkey,
    spendable,
    dailySpendCap,
    ...(hotkeyOwner !== undefined ? { hotkeyOwner } : {}),
  },
})

// 1 gamma is 1 USD: in AUD it takes TAO's AUD/USD cross rate
const GAMMA_RATES = { aud: { price: 1.5 } } as TokenRates

const toBalances = (values: ReturnType<typeof deposit>[]) =>
  new Balances([
    new Balance(
      {
        source: "substrate-gamma",
        status: "live",
        networkId: "bittensor",
        address: ADDRESS,
        tokenId: token.id,
        values,
      } as BalanceJson,
      { tokens: { [token.id]: token }, tokenRates: { [token.id]: GAMMA_RATES } }
    ),
  ])

const balances = toBalances([
  deposit(OPEN_HOTKEY, "154770370", "154770370", null),
  deposit(PAUSED_HOTKEY, "2000000000", "0", "0"),
])

vi.mock("@ui/state/chaindata", () => ({
  useToken: () => token,
  useNetworkById: () => network,
  useTokensMap: () => ({ [token.id]: token }),
  useNetworksMapById: () => ({ [network.id]: network }),
}))
vi.mock("@ui/state/settings", () => ({
  useSelectedCurrency: () => "aud",
  useSettingValue: () => false,
}))
vi.mock("@ui/state/tokenRates", () => ({
  useTokenRates: () => ({ usd: { price: 250 } }),
}))
vi.mock("@ui/state/fiatFromUsd", () => ({ useFiatFromUsd: (usd: number) => usd }))
vi.mock("@ui/state/bittensor", () => ({
  useBittensorValidator: () => ({ status: "loaded", data: null }),
}))
vi.mock("@ui/domains/Portfolio/usePortfolioNavigation", () => ({
  usePortfolioNavigation: () => ({ selectedAccount: { address: ADDRESS } }),
}))

vi.mock("@ui/domains/Asset/TokenLogo", () => ({ TokenLogo: () => null }))
vi.mock("@ui/domains/Networks/NetworkLogo", () => ({ NetworkLogo: () => null }))
vi.mock("@ui/domains/Networks/NetworkName", () => ({ NetworkName: () => null }))
vi.mock("@ui/domains/Staking/Bond/BondButton", () => ({ BondButton: () => null }))
vi.mock("@ui/domains/Staking/Bittensor/components/BittensorHotkeyAvatar", () => ({
  BittensorHotkeyAvatar: () => null,
}))
vi.mock("../BittensorUnstakeButton", () => ({ BittensorUnstakeButton: () => null }))
vi.mock("../CopyAddressButton", () => ({ CopyAddressButton: () => null }))
vi.mock("../SendFundsTokenButton", () => ({ SendFundsTokenButton: () => null }))
vi.mock("../TokenContextMenu", () => ({ TokenContextMenu: () => null }))
vi.mock("../DashboardTokenBalances/LockedExtra", () => ({ LockedExtra: () => null }))
vi.mock("../PopupTokenBalances/LockedExtra", () => ({ LockedExtra: () => null }))

const textOf = (element: HTMLElement) => element.textContent?.replaceAll("\u200E", "")

const rowTextOf = (hotkey: string) => {
  let row = screen.getByText(hotkey)
  while (!row.textContent?.includes("Spendable") && row.parentElement) row = row.parentElement
  return textOf(row)
}

const fiatTextsIn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".fiat")].map(textOf)

const ROW_FIAT = ["A$3.00", "A$0.23"]

describe.each([
  ["dashboard", TokenBalances, ["A$3.23", ...ROW_FIAT]],
  ["popup", PopupTokenBalances, ROW_FIAT],
])("%s TokenBalancesList for gamma credits", (_, View, fiatTexts) => {
  it("lists one row per deposit with its API key, spendable amount, cap and fiat", async () => {
    const { container } = render(<View tokenId={token.id} balances={balances} />)

    const pausedRow = rowTextOf("5DbyUg…JCP5Ck")
    expect(pausedRow).toContain("Spendable 0 γSN53")
    expect(pausedRow).toContain("Paused")
    expect(pausedRow).not.toContain("No cap")

    const openRow = rowTextOf("5ExmGp…UokHns")
    expect(openRow).toContain("Spendable 0.1548 γSN53")
    expect(openRow).toContain("No cap")
    expect(openRow).not.toContain("Paused")

    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts))
    expect(screen.queryByText("Lent")).toBeNull()
  })

  it("tags a deposit as lent when its key is neither the account nor linked to it, and shows the lent subtotal", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([
          deposit(OPEN_HOTKEY, "154770370", "154770370", null, ADDRESS),
          deposit(PAUSED_HOTKEY, "2000000000", "0", "0", SECOND_ACCOUNT),
          deposit(LENT_HOTKEY, "3504019047047", "3504019047047", null, null),
        ])}
      />
    )

    expect(rowTextOf("5CPkt5…9vC51F")).toContain("Lent")
    expect(rowTextOf("5DbyUg…JCP5Ck")).toContain("Lent")
    expect(rowTextOf("5ExmGp…UokHns")).not.toContain("Lent")
    const header = screen.getByText("SN53 engy credits").parentElement?.parentElement
    expect(header && textOf(header)).toContain("Lent 3,506 γSN53")

    const [tag] = screen.getAllByRole("button", { name: "Lent" })
    act(() => tag.focus())
    expect(document.activeElement).toBe(tag)
    const tooltip = await screen.findByRole("tooltip")
    expect(textOf(tooltip)).toBe(
      "You own this. The API key it sits on can spend it. Move it back any time; spent gamma isn't returned."
    )
    expect(tag.getAttribute("aria-describedby")).toBe(tooltip.id)
  })
})

describe("dashboard TokenBalancesDetailRow", () => {
  it("puts a conviction lock's validator tag straight into the title suffix", () => {
    render(
      <TokenBalancesDetailRow
        row={{
          key: "conviction-lock",
          title: "Conviction lock",
          tokens: BigNumber(1),
          fiat: null,
          locked: true,
          hotkey: OPEN_HOTKEY,
          balance: null,
        }}
        status={{ status: "live" }}
        symbol="TAO"
        tokenId={token.id}
      />
    )

    const tag = screen.getByText("5ExmGp…UokHns").parentElement
    expect(tag?.parentElement?.className).toBe("min-w-0 self-center")
  })
})
