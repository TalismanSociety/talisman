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
const OTHER_COLDKEY = "5F4oDYTCPv7MbVspR74DHfPRG7jXC45hC32NakodepKmgvT6"
const SECOND_ACCOUNT = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const CONTACT = "5GpE6BzryYDYxfnhjbQWWCj7Th1B9ak2ztoo5hBC9HEnwhUi"

const network = { id: "bittensor", name: "Bittensor", platform: "polkadot" } as Network

const token: SubGammaToken = {
  id: "bittensor:substrate-gamma:53",
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 53,
  subnetName: "engy",
  symbol: "بSN53",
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

const borrowed = (lender: string, balance: string) => ({
  type: "extra",
  label: `gamma-borrowed:${lender}`,
  amount: balance,
  meta: { type: "gamma-borrowed", lender, spendable: balance, dailySpendCap: null },
})

// 1 gamma is 1 USD: in AUD it takes TAO's AUD/USD cross rate
const GAMMA_RATES = { aud: { price: 1.5 } } as TokenRates

/** gamma the account holds at no key */
const held = (amount: string) => ({ type: "free", label: "free", amount })

const toBalances = (
  values: (ReturnType<typeof deposit> | ReturnType<typeof borrowed> | ReturnType<typeof held>)[]
) =>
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
  useNetworkByGenesisHash: () => null,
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
vi.mock("@ui/state/accounts", () => ({
  useAccountByAddress: (address: string) =>
    [
      { address: ADDRESS, type: "keypair", name: "Main" },
      { address: SECOND_ACCOUNT, type: "ledger-polkadot", name: "Ledger" },
      { address: CONTACT, type: "contact", name: "Lium" },
    ].find((account) => account.address === address),
}))
vi.mock("@ui/hooks/useOnChainId", () => ({ useOnChainId: () => [null] }))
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

/** a row holds either its own deposit's spendable amount or a locked amount with its fiat */
const rowTextOf = (hotkey: string) => {
  let row = screen.getByText(hotkey)
  while (
    !row.textContent?.includes("Spendable") &&
    !row.querySelector(".fiat") &&
    row.parentElement
  )
    row = row.parentElement
  return textOf(row)
}

const fiatTextsIn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".fiat")].map(textOf)

// the dashboard shows an own deposit's spendable amount instead of its fiat
describe.each([
  ["dashboard", TokenBalances, { own: ["A$3.23"], withBorrowed: ["A$3.23", "A$0.30"] }],
  [
    "popup",
    PopupTokenBalances,
    { own: ["A$3.00", "A$0.23"], withBorrowed: ["A$3.00", "A$0.30", "A$0.23"] },
  ],
])("%s TokenBalancesList for gamma credits", (_, View, fiatTexts) => {
  it("lists one unlocked row per own deposit with its API key and spendable amount", async () => {
    const { container } = render(<View tokenId={token.id} balances={balances} />)

    const pausedRow = rowTextOf("5DbyUg…JCP5Ck")
    expect(pausedRow).toContain("Spendable 0 بSN53")
    expect(pausedRow).toContain("Paused")
    expect(pausedRow).not.toContain("No cap")

    const openRow = rowTextOf("5ExmGp…UokHns")
    expect(openRow).toContain("Spendable 0.1548 بSN53")
    expect(openRow).not.toContain("cap")
    expect(openRow).not.toContain("limit")
    expect(openRow).not.toContain("Paused")
    expect(screen.queryByText("API key")).toBeNull()

    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.own))
    expect(screen.queryByText("Lent")).toBeNull()
  })

  it("shows a deposit's daily limit only when it has one", () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([deposit(OPEN_HOTKEY, "2000000000", "1500000000", "1500000000")])}
      />
    )

    expect(rowTextOf("5ExmGp…UokHns")).toContain("Daily limit: 1.5 بSN53")
  })

  it("tags a deposit as lent when its key is neither the account nor linked to it, with no subtotal in the header", async () => {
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
    expect(rowTextOf("5CPkt5…9vC51F")).not.toContain("Spendable")
    expect(rowTextOf("5DbyUg…JCP5Ck")).toContain("Lent")
    expect(rowTextOf("5DbyUg…JCP5Ck")).not.toContain("Spendable")
    expect(rowTextOf("5ExmGp…UokHns")).not.toContain("Lent")
    const header = screen.getByText("SN53 engy credits").parentElement?.parentElement
    expect(header && textOf(header)).not.toContain("Lent")
    expect(header && textOf(header)).not.toContain("Borrowed")

    const [tag] = screen.getAllByRole("button", { name: "Lent" })
    act(() => tag.focus())
    expect(document.activeElement).toBe(tag)
    const tooltip = await screen.findByRole("tooltip")
    expect(textOf(tooltip)).toBe(
      "You own this. The API key it sits on can spend it. Move it back any time; spent gamma isn't returned."
    )
    expect(tag.getAttribute("aria-describedby")).toBe(tooltip.id)
  })

  it("shows borrowed gamma of an account without its own, outside every total", async () => {
    const { container } = render(
      <View tokenId={token.id} balances={toBalances([borrowed(OTHER_COLDKEY, "198130878")])} />
    )

    const row = rowTextOf("5F4oDY…KmgvT6")
    expect(row).toContain("Lender")
    expect(row).toContain("Borrowed")
    expect(row).not.toContain("Spendable")
    const header = screen.getByText("SN53 engy credits").parentElement?.parentElement
    expect(header && textOf(header)).not.toContain("Borrowed")
    expect(header && textOf(header)).not.toContain("Lent")
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(["A$0.30"]))

    const tag = screen.getByRole("button", { name: "Borrowed" })
    act(() => tag.focus())
    expect(document.activeElement).toBe(tag)
    const tooltip = await screen.findByRole("tooltip")
    expect(textOf(tooltip)).toBe(
      "Lent to this account by 5F4oDY…KmgvT6. This account can spend it. It isn't counted in your total, and the lender can take it back at any time."
    )
    expect(tag.getAttribute("aria-describedby")).toBe(tooltip.id)
  })

  it("names a lender that is a contact, beside the account's own deposits", async () => {
    const { container } = render(
      <View
        tokenId={token.id}
        balances={toBalances([
          deposit(OPEN_HOTKEY, "154770370", "154770370", null),
          deposit(PAUSED_HOTKEY, "2000000000", "0", "0"),
          borrowed(CONTACT, "198130878"),
        ])}
      />
    )

    expect(screen.getByText("Lium")).toBeTruthy()
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.withBorrowed))

    act(() => screen.getByRole("button", { name: "Borrowed" }).focus())
    expect(textOf(await screen.findByRole("tooltip"))).toBe(
      "Lent to this account by Lium. This account can spend it. It isn't counted in your total, and the lender can take it back at any time."
    )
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

describe("dashboard TokenBalancesList header for gamma credits", () => {
  const OWN_DEPOSIT = deposit(OPEN_HOTKEY, "154770370", "154770370", null)

  it.each([
    ["held gamma alone as available", [held("300000000")], ["", "0.3 بSN53A$0.45"]],
    [
      "held gamma as available beside deposits as credits",
      [OWN_DEPOSIT, held("300000000")],
      ["0.1548 بSN53A$0.23", "0.3 بSN53A$0.45"],
    ],
    [
      "deposits alone as credits, with no available cell",
      [OWN_DEPOSIT],
      ["0.1548 بSN53A$0.23", ""],
    ],
  ])("shows %s", async (_, values, cells) => {
    render(<TokenBalances tokenId={token.id} balances={toBalances(values)} />)
    const header = screen.getByText("SN53 engy credits").closest(".grid")

    await waitFor(() =>
      expect(
        [...(header?.children ?? [])].slice(1).map((cell) => textOf(cell as HTMLElement))
      ).toEqual(cells)
    )
  })
})
