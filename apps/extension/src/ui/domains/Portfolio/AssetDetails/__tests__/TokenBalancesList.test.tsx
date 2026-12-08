import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { Network, SubGammaToken } from "@talismn/chaindata-provider"
import { TalismanOrb } from "@talismn/orb"
import type { TokenRates } from "@talismn/token-rates"
import { render, screen, waitFor } from "@testing-library/react"
import BigNumber from "bignumber.js"
import { beforeEach, describe, expect, it, vi } from "vitest"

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

const borrowed = (lender: string, balance: string, dailySpendCap: string | null = null) => ({
  type: "extra",
  label: `gamma-borrowed:${lender}`,
  amount: balance,
  meta: { type: "gamma-borrowed", lender, spendable: balance, dailySpendCap },
})

// 1 gamma is 1 USD: in AUD it takes TAO's AUD/USD cross rate
const GAMMA_RATES = { aud: { price: 1.5 } } as TokenRates

/** gamma the account holds at no key */
const held = (amount: string) => ({ type: "free", label: "free", amount })

type GammaValue = ReturnType<typeof deposit> | ReturnType<typeof borrowed> | ReturnType<typeof held>

const gammaBalance = (address: string, values: GammaValue[]) =>
  new Balance(
    {
      source: "substrate-gamma",
      status: "live",
      networkId: "bittensor",
      address,
      tokenId: token.id,
      values,
    } as BalanceJson,
    { tokens: { [token.id]: token }, tokenRates: { [token.id]: GAMMA_RATES } }
  )

const toBalances = (values: GammaValue[]) => new Balances([gammaBalance(ADDRESS, values)])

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
/** the wallet's hide balances setting */
const settings = vi.hoisted(() => ({ hideBalances: false }))
vi.mock("@ui/state/settings", () => ({
  useSelectedCurrency: () => "aud",
  useSettingValue: (key: string) => key === "hideBalances" && settings.hideBalances,
  useSetting: () => ["talisman-orb", () => {}],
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
/** the selected account; undefined shows all accounts */
const navigation = vi.hoisted(() => ({
  selectedAccount: undefined as { address: string } | undefined,
}))
vi.mock("@ui/domains/Portfolio/usePortfolioNavigation", () => ({
  usePortfolioNavigation: () => navigation,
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

const textOf = (element: Element) => element.textContent?.replaceAll("\u200E", "")

/** the innermost element that reads `text`, even when it is split across elements like a loan title */
const byWholeText = (text: string) => (_: string, element: Element | null) =>
  !!element &&
  textOf(element) === text &&
  ![...element.children].some((child) => textOf(child) === text)

/** the row a text sits in: the nearest element around it that holds an amount's fiat */
const rowTextOf = (text: string) => {
  let row = screen.getByText(byWholeText(text))
  while (!row.querySelector(".fiat") && row.parentElement) row = row.parentElement
  return textOf(row)
}

const fiatTextsIn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".fiat")].map(textOf)

// the dashboard's network row repeats the totals: locked first, then available
describe.each([
  [
    "dashboard",
    TokenBalances,
    {
      own: ["A$3.23", "A$3.23"],
      borrowed: ["A$0.00", "A$0.30"],
      withBorrowed: ["A$3.23", "A$3.23", "A$0.30"],
    },
  ],
  [
    "popup",
    PopupTokenBalances,
    { own: ["A$3.23"], borrowed: ["A$0.30"], withBorrowed: ["A$3.23", "A$0.30"] },
  ],
])("%s TokenBalancesList for gamma credits", (_, View, fiatTexts) => {
  beforeEach(() => {
    navigation.selectedAccount = { address: ADDRESS }
  })

  it("puts the deposits on the account's own keys in its Available row", async () => {
    const { container } = render(<View tokenId={token.id} balances={balances} />)

    await waitFor(() => expect(rowTextOf("Available")).toContain("2.154 بSN53"))
    expect(screen.queryByText("5ExmGp…UokHns")).toBeNull()
    expect(screen.queryByText("5DbyUg…JCP5Ck")).toBeNull()
    expect(screen.queryByText("Lent")).toBeNull()
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.own))
  })

  it("shows one Lent row per key the account lent to, titled with the key", async () => {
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

    await waitFor(() =>
      expect(rowTextOf("Lent to 5CPkt5…9vC51F")).toContain("Lent to 5CPkt5…9vC51F3,504 بSN53")
    )
    await waitFor(() => expect(rowTextOf("Lent to 5DbyUg…JCP5Ck")).toContain("2 بSN53"))
    expect(rowTextOf("Lent to 5DbyUg…JCP5Ck")).toContain("Paused")
    expect(screen.queryByText(/5ExmGp…UokHns/)).toBeNull()
    // one account's view names no owner, as for every other token
    expect(screen.queryByText("Main")).toBeNull()
    expect(screen.queryByRole("button", { name: "Lent" })).toBeNull()
    await waitFor(() => expect(rowTextOf("Available")).toContain("0.1548 بSN53"))
  })

  it("shows borrowed gamma as a Borrowed row titled with the lender, outside every total", async () => {
    const { container } = render(
      <View tokenId={token.id} balances={toBalances([borrowed(OTHER_COLDKEY, "198130878")])} />
    )

    await waitFor(() =>
      expect(rowTextOf("Borrowed from 5F4oDY…KmgvT6")).toContain(
        "Borrowed from 5F4oDY…KmgvT60.1981 بSN53"
      )
    )
    expect(screen.queryByText("Main")).toBeNull()
    expect(screen.queryByText("Lender")).toBeNull()
    expect(screen.queryByRole("button", { name: "Borrowed" })).toBeNull()
    expect(screen.queryByText("Available")).toBeNull()
    expect(screen.queryByText(/Daily limit/)).toBeNull()
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.borrowed))
  })

  it("shows a capped loan's daily limit on its Borrowed row", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([borrowed(OTHER_COLDKEY, "198130878", "50000000")])}
      />
    )

    await waitFor(() => expect(rowTextOf("Borrowed from 5F4oDY…KmgvT6")).toContain("0.1981 بSN53"))
    expect(rowTextOf("Borrowed from 5F4oDY…KmgvT6")).toContain("Daily limit: 0.05 بSN53")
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

    await waitFor(() => expect(rowTextOf("Borrowed from Lium")).toContain("0.1981 بSN53"))
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.withBorrowed))
  })
})

describe.each([
  ["dashboard", TokenBalances],
  ["popup", PopupTokenBalances],
])("%s TokenBalancesList for gamma credits of all accounts", (_, View) => {
  beforeEach(() => {
    navigation.selectedAccount = undefined
  })

  it("shows a lent deposit as a Lent row of the lender, titled with the key", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([deposit(LENT_HOTKEY, "3504019047047", "3504019047047", null, null)])}
      />
    )

    await waitFor(() =>
      expect(rowTextOf("Lent to 5CPkt5…9vC51F")).toContain("Lent to 5CPkt5…9vC51FMain3,504 بSN53")
    )
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("shows the key's icon, not the lender's, beside its name in a Lent title", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([deposit(LENT_HOTKEY, "3504019047047", "3504019047047", null, null)])}
      />
    )
    const { container: keyOrb } = render(<TalismanOrb seed={LENT_HOTKEY} />)
    const coloursOf = (element: Element | null | undefined) =>
      [...(element?.querySelectorAll("stop") ?? [])].map((stop) => stop.getAttribute("stop-color"))

    const title = await screen.findByText(byWholeText("Lent to 5CPkt5…9vC51F"))
    expect(coloursOf(title.querySelector("svg"))).toEqual(coloursOf(keyOrb))
  })

  it("shows gamma borrowed from outside the wallet as a Borrowed row of the borrower, titled with the lender", async () => {
    render(<View tokenId={token.id} balances={toBalances([borrowed(CONTACT, "198130878")])} />)

    await waitFor(() =>
      expect(rowTextOf("Borrowed from Lium")).toContain("Borrowed from LiumMain0.1981 بSN53")
    )
  })

  it("shows a loan between two of the wallet's accounts once, as the lender's Lent row", async () => {
    const { container } = render(
      <View
        tokenId={token.id}
        balances={
          new Balances([
            gammaBalance(ADDRESS, [
              deposit(SECOND_ACCOUNT, "198130878", "198130878", null, SECOND_ACCOUNT),
            ]),
            gammaBalance(SECOND_ACCOUNT, [borrowed(ADDRESS, "198130878")]),
          ])
        }
      />
    )

    await waitFor(() =>
      expect(rowTextOf("Lent to Ledger")).toContain("Lent to LedgerMain0.1981 بSN53")
    )
    expect(screen.queryByText(/^Borrowed/)).toBeNull()
    await waitFor(() =>
      expect(fiatTextsIn(container).filter((f) => f === "A$0.30").length).toBe(
        View === TokenBalances ? 2 : 1
      )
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
          lockHotkey: OPEN_HOTKEY,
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

  it("puts a locked row's spend limit in the Available column", () => {
    const { container } = render(
      <TokenBalancesDetailRow
        row={{
          key: "gamma-borrowed",
          title: "Borrowed",
          tokens: BigNumber(1),
          fiat: null,
          locked: true,
          spendLimit: BigNumber(0.1),
          balance: null,
        }}
        status={{ status: "live" }}
        symbol="بSN53"
        tokenId={token.id}
      />
    )

    // title, Locked, Available
    const [title, locked, available] = [...(container.firstElementChild?.children ?? [])]
    expect(title?.textContent).toBe("Borrowed")
    expect(locked?.textContent).not.toContain("Daily limit")
    expect(available?.textContent).toContain("Daily limit: 0.1 بSN53")
  })

  it("hides a spend limit with the other balances", () => {
    settings.hideBalances = true
    try {
      render(
        <TokenBalancesDetailRow
          row={{
            key: "gamma-borrowed",
            title: "Borrowed",
            tokens: BigNumber(1),
            fiat: null,
            locked: true,
            spendLimit: BigNumber(0.1),
            balance: null,
          }}
          status={{ status: "live" }}
          symbol="بSN53"
          tokenId={token.id}
        />
      )

      const limit = screen.getByText(/Daily limit/)
      expect(limit.textContent).not.toContain("0.1")
      expect(limit.querySelector(".tokens")?.classList).toContain("balance-revealable")
    } finally {
      settings.hideBalances = false
    }
  })
})

describe("dashboard TokenBalancesList header for gamma credits", () => {
  beforeEach(() => {
    navigation.selectedAccount = { address: ADDRESS }
  })

  const OWN_DEPOSIT = deposit(OPEN_HOTKEY, "154770370", "154770370", null)
  const LENT_DEPOSIT = deposit(LENT_HOTKEY, "200000000", "200000000", null, null)

  it.each([
    ["held gamma alone as available", [held("300000000")], ["", "0.3 بSN53A$0.45"]],
    [
      "own deposits as available beside held gamma",
      [OWN_DEPOSIT, held("300000000")],
      ["", "0.4548 بSN53A$0.68"],
    ],
    [
      "lent deposits as locked and own ones as available",
      [OWN_DEPOSIT, LENT_DEPOSIT],
      ["0.2 بSN53A$0.30", "0.1548 بSN53A$0.23"],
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
