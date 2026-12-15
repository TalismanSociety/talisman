import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { Network, SubGammaToken } from "@talismn/chaindata-provider"
import { TalismanOrb } from "@talismn/orb"
import type { TokenRates } from "@talismn/token-rates"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { shortenAddress } from "@ui/util/shortenAddress"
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

const deposit = (
  hotkey: string,
  balance: string,
  spendable: string,
  dailySpendCap: string | null,
  ownership: "own" | "lent" | "unknown" = "own"
) => ({
  type: "reserved",
  label: `gamma-deposit:${hotkey}`,
  amount: balance,
  meta: {
    type: "gamma-deposit",
    ownership,
    hotkey,
    spendable,
    dailySpendCap,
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
  useIsBittensorPqAccount: () => false,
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

/** the row an element sits in: the nearest element around it that holds an amount's fiat */
const rowOf = (element: HTMLElement) => {
  let row = element
  while (!row.querySelector(".fiat") && row.parentElement) row = row.parentElement
  return row
}

const rowTextOf = (text: string) => textOf(rowOf(screen.getByText(byWholeText(text))))

const positionTitle = (title: "Lent" | "Borrowed" | "Deposited", rowText: string) => {
  const titles = screen
    .getAllByText(byWholeText(title))
    .filter((element) => textOf(rowOf(element))?.includes(rowText))
  expect(titles).toHaveLength(1)
  return titles[0] as HTMLElement
}

const hoverPosition = async (title: HTMLElement) => {
  fireEvent.mouseEnter(title)
  return screen.findByRole("tooltip")
}

const writeText = vi.fn((_: string) => Promise.resolve())
Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })

const coloursOf = (element: Element | null | undefined) =>
  [...(element?.querySelectorAll("stop") ?? [])].map((stop) => stop.getAttribute("stop-color"))

const fiatTextsIn = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".fiat")].map(textOf)

// the dashboard's network row repeats the totals: locked first, then available
describe.each([
  [
    "dashboard",
    TokenBalances,
    {
      own: ["A$3.23", "A$0.00", "A$3.00", "A$0.23"],
      borrowed: ["A$0.00", "A$0.30"],
      withBorrowed: ["A$3.23", "A$0.00", "A$3.00", "A$0.23", "A$0.30"],
    },
  ],
  [
    "popup",
    PopupTokenBalances,
    {
      own: ["A$3.00", "A$0.23"],
      borrowed: ["A$0.30"],
      withBorrowed: ["A$3.00", "A$0.23", "A$0.30"],
    },
  ],
])("%s TokenBalancesList for gamma credits", (_, View, fiatTexts) => {
  beforeEach(() => {
    navigation.selectedAccount = { address: ADDRESS }
  })

  it("shows one row for each deposit and identifies its key", async () => {
    const { container } = render(<View tokenId={token.id} balances={balances} />)
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.own))
    expect(screen.getAllByText(byWholeText("Deposited"))).toHaveLength(2)
    expect(screen.queryByText("Excluded from total")).toBeNull()
    expect(screen.queryByText("Lent")).toBeNull()
    expect(screen.queryByText("Unallocated")).toBeNull()
    const paused = positionTitle("Deposited", "Paused")
    const tooltip = await hoverPosition(paused)
    expect(textOf(tooltip)).toContain(shortenAddress(PAUSED_HOTKEY, 6, 6))
    expect(textOf(tooltip)).toContain("can’t spend these credits because the daily limit is zero.")
    expect(textOf(tooltip)).not.toContain(PAUSED_HOTKEY)
  })

  it("separates directly held credits from a paused deposit on the account itself", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([held("100000000"), deposit(ADDRESS, "183365166", "0", "0")])}
      />
    )
    await waitFor(() => expect(rowTextOf("Unallocated")).toContain("0.1 بSN53"))
    expect(rowTextOf("Deposited")).toContain("Paused")
    await waitFor(() => expect(rowTextOf("Deposited")).toContain("0.1834 بSN53"))
    expect(screen.queryByText("Available")).toBeNull()
    expect(screen.queryByText("Lent")).toBeNull()
    const tooltip = await hoverPosition(screen.getByText(byWholeText("Deposited")))
    expect(textOf(tooltip)).toContain(
      "Main can’t spend these credits because the daily limit is zero."
    )
    const name = within(tooltip).getByText("Main")
    const avatar = tooltip.querySelector("svg")
    expect(avatar?.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(textOf(tooltip)).not.toContain(ADDRESS)
    const copy = within(tooltip).getByRole("button")
    expect(name.compareDocumentPosition(copy)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    fireEvent.click(copy)
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS)
  })

  it.each([
    [null, "can spend these credits on subnet services without a daily limit."],
    ["500000000", "can spend these credits on subnet services up to the daily limit."],
  ] as const)(
    "explains a fully spendable deposit with a daily limit of %s",
    async (limit, message) => {
      render(
        <View
          tokenId={token.id}
          balances={toBalances([deposit(OPEN_HOTKEY, "100000000", "100000000", limit)])}
        />
      )
      act(() => screen.getByText(byWholeText("Deposited")).focus())
      const tooltip = await screen.findByRole("tooltip")
      expect(textOf(tooltip)).toContain(message)
      expect(textOf(tooltip)).not.toContain(OPEN_HOTKEY)
      expect(textOf(tooltip)).toContain(shortenAddress(OPEN_HOTKEY, 6, 6))
    }
  )

  it("displays an unknown owner neutrally while preserving the key and limit", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([
          deposit(OPEN_HOTKEY, "400000000", "100000000", "100000000", "unknown"),
        ])}
      />
    )
    await waitFor(() => expect(rowTextOf("Deposited")).toContain("Daily limit: 0.1 بSN53"))
    expect(screen.queryByText("Lent")).toBeNull()
    const title = screen.getByText(byWholeText("Deposited"))
    act(() => title.focus())
    const tooltip = await screen.findByRole("tooltip")
    expect(textOf(tooltip)).toContain(shortenAddress(OPEN_HOTKEY, 6, 6))
    expect(textOf(tooltip)).toContain(
      "You own these credits, but we couldn’t confirm who controls this address."
    )
    expect(textOf(tooltip)).not.toContain(OPEN_HOTKEY)
  })

  it("shows one Lent row per key the account lent to, naming the key on hover", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([
          deposit(OPEN_HOTKEY, "154770370", "154770370", null),
          deposit(PAUSED_HOTKEY, "2000000000", "0", "0", "lent"),
          deposit(LENT_HOTKEY, "3504019047047", "3504019047047", null, "lent"),
        ])}
      />
    )

    await waitFor(() =>
      expect(textOf(rowOf(positionTitle("Lent", "3,504")))).toContain("Lent3,504 بSN53")
    )
    const paused = positionTitle("Lent", "Paused")
    expect(textOf(rowOf(paused))).toContain("2 بSN53")
    // the account's own key is not lent
    expect(screen.getAllByText(byWholeText("Lent"))).toHaveLength(2)
    expect(textOf(await hoverPosition(paused))).toBe(
      `Lent to ${shortenAddress(PAUSED_HOTKEY, 6, 6)}Spending is paused because the daily limit is zero.`
    )
    // one account's view names no owner, as for every other token
    expect(screen.queryByText("Main")).toBeNull()
    expect(screen.queryByRole("button", { name: "Lent" })).toBeNull()
    await waitFor(() => expect(rowTextOf("Deposited")).toContain("0.1548 بSN53"))
  })

  it("shows borrowed gamma as a Borrowed row naming the lender on hover, outside every total", async () => {
    const { container } = render(
      <View tokenId={token.id} balances={toBalances([borrowed(OTHER_COLDKEY, "198130878")])} />
    )

    await waitFor(() => expect(rowTextOf("Borrowed")).toContain("Borrowed0.1981 بSN53"))
    expect(screen.queryByText("Main")).toBeNull()
    expect(screen.queryByText("Lender")).toBeNull()
    expect(screen.getByRole("heading", { name: "Excluded from total" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Borrowed" })).toBeNull()
    expect(screen.queryByText("Available")).toBeNull()
    expect(screen.queryByText(/Daily limit/)).toBeNull()
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.borrowed))
    expect(textOf(await hoverPosition(screen.getByText(byWholeText("Borrowed"))))).toBe(
      `Borrowed from ${shortenAddress(OTHER_COLDKEY, 6, 6)}`
    )
  })

  it("shows the lender on keyboard focus", async () => {
    render(
      <View tokenId={token.id} balances={toBalances([borrowed(OTHER_COLDKEY, "198130878")])} />
    )

    const title = await screen.findByText(byWholeText("Borrowed"))
    expect(title.tabIndex).toBe(0)
    act(() => title.focus())
    expect(textOf(await screen.findByRole("tooltip"))).toBe(
      `Borrowed from ${shortenAddress(OTHER_COLDKEY, 6, 6)}`
    )
  })

  it("shows a capped loan's daily limit on its Borrowed row", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([borrowed(OTHER_COLDKEY, "198130878", "50000000")])}
      />
    )

    await waitFor(() => expect(rowTextOf("Borrowed")).toContain("0.1981 بSN53"))
    expect(rowTextOf("Borrowed")).toContain("Daily limit: 0.05 بSN53")
    const tooltip = await hoverPosition(screen.getByText(byWholeText("Borrowed")))
    expect(textOf(tooltip)).toContain(
      "The spending allowance refills up to the daily limit of 0.05 بSN53."
    )
  })

  it("explains a paused loan without showing a numeric limit", async () => {
    render(<View tokenId={token.id} balances={toBalances([borrowed(CONTACT, "500000000", "0")])} />)
    expect(rowTextOf("Borrowed")).toContain("Paused")
    const tooltip = await hoverPosition(screen.getByText(byWholeText("Borrowed")))
    expect(textOf(tooltip)).toBe(
      "Borrowed from LiumSpending is paused because the daily limit is zero."
    )
  })

  it("hides the limit inside the loan tooltip with balances", async () => {
    settings.hideBalances = true
    try {
      render(
        <View
          tokenId={token.id}
          balances={toBalances([
            deposit(LENT_HOTKEY, "300000000", "100000000", "100000000", "lent"),
          ])}
        />
      )
      const tooltip = await hoverPosition(screen.getByText(byWholeText("Lent")))
      expect(textOf(tooltip)).toContain("The spending allowance refills")
      expect(textOf(tooltip)).not.toContain("0.1")
      expect(tooltip.querySelector(".tokens")?.classList).toContain("balance-revealable")
    } finally {
      settings.hideBalances = false
    }
  })

  it("names a lender that is a contact on hover, beside the account's own deposits", async () => {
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

    await waitFor(() => expect(rowTextOf("Borrowed")).toContain("0.1981 بSN53"))
    await waitFor(() => expect(fiatTextsIn(container)).toEqual(fiatTexts.withBorrowed))
    expect(textOf(await hoverPosition(screen.getByText(byWholeText("Borrowed"))))).toBe(
      "Borrowed from Lium"
    )
  })
})

describe.each([
  ["dashboard", TokenBalances],
  ["popup", PopupTokenBalances],
])("%s TokenBalancesList for gamma credits of all accounts", (_, View) => {
  beforeEach(() => {
    navigation.selectedAccount = undefined
  })

  it("groups all borrowed credits after owned balances under one heading", async () => {
    render(
      <View
        tokenId={token.id}
        balances={
          new Balances([
            gammaBalance(ADDRESS, [held("120000000"), borrowed(CONTACT, "165100000", "100000000")]),
            gammaBalance(SECOND_ACCOUNT, [borrowed(OTHER_COLDKEY, "400000000")]),
          ])
        }
      />
    )
    const heading = screen.getByRole("heading", { name: "Excluded from total" })
    const titles = screen.getAllByText(byWholeText("Borrowed"))
    expect(titles).toHaveLength(2)
    expect(screen.getByText("Unallocated").compareDocumentPosition(heading)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    for (const title of titles)
      expect(heading.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    await waitFor(() => expect(textOf(rowOf(titles[0]))).toContain("0.4 بSN53"))
  })

  it("shows a lent deposit as a Lent row of the lender", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([
          deposit(LENT_HOTKEY, "3504019047047", "3504019047047", null, "lent"),
        ])}
      />
    )

    await waitFor(() => expect(rowTextOf("Lent")).toContain("LentMain3,504 بSN53"))
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("shows the key's icon, not the lender's, in a Lent title's tooltip", async () => {
    render(
      <View
        tokenId={token.id}
        balances={toBalances([
          deposit(LENT_HOTKEY, "3504019047047", "3504019047047", null, "lent"),
        ])}
      />
    )
    const { container: keyOrb } = render(<TalismanOrb seed={LENT_HOTKEY} />)

    const tooltip = await hoverPosition(await screen.findByText(byWholeText("Lent")))
    expect(textOf(tooltip)).toBe(`Lent to ${shortenAddress(LENT_HOTKEY, 6, 6)}`)
    expect(coloursOf(tooltip)).toEqual(coloursOf(keyOrb))
    fireEvent.click(within(tooltip).getByRole("button"))
    expect(writeText).toHaveBeenLastCalledWith(LENT_HOTKEY)
  })

  it("shows gamma borrowed from outside the wallet as a Borrowed row of the borrower, naming the lender on hover", async () => {
    render(<View tokenId={token.id} balances={toBalances([borrowed(CONTACT, "198130878")])} />)

    await waitFor(() => expect(rowTextOf("Borrowed")).toContain("BorrowedMain0.1981 بSN53"))
    expect(textOf(await hoverPosition(screen.getByText(byWholeText("Borrowed"))))).toBe(
      "Borrowed from Lium"
    )
  })

  it("shows a loan between two of the wallet's accounts once, as the lender's Lent row", async () => {
    const { container } = render(
      <View
        tokenId={token.id}
        balances={
          new Balances([
            gammaBalance(ADDRESS, [
              deposit(SECOND_ACCOUNT, "198130878", "198130878", null, "lent"),
            ]),
            gammaBalance(SECOND_ACCOUNT, [borrowed(ADDRESS, "198130878")]),
          ])
        }
      />
    )

    await waitFor(() => expect(rowTextOf("Lent")).toContain("LentMain0.1981 بSN53"))
    expect(screen.queryByText(/^Borrowed/)).toBeNull()
    await waitFor(() =>
      expect(fiatTextsIn(container).filter((f) => f === "A$0.30").length).toBe(
        View === TokenBalances ? 2 : 1
      )
    )
  })

  it.each(["own", "unknown"] as const)(
    "shows a matching %s deposit only once across accounts",
    async (ownership) => {
      render(
        <View
          tokenId={token.id}
          balances={
            new Balances([
              gammaBalance(ADDRESS, [
                deposit(SECOND_ACCOUNT, "198130878", "198130878", null, ownership),
              ]),
              gammaBalance(SECOND_ACCOUNT, [borrowed(ADDRESS, "198130878")]),
            ])
          }
        />
      )

      await waitFor(() => expect(rowTextOf("Deposited")).toContain("0.1981 بSN53"))
      expect(screen.queryByText(/^Borrowed/)).toBeNull()
      expect(screen.queryByText(/^Lent/)).toBeNull()
    }
  )

  it("copies the other side's address, not the owner's, from a loan title's tooltip", async () => {
    render(
      <View
        tokenId={token.id}
        balances={new Balances([gammaBalance(ADDRESS, [borrowed(SECOND_ACCOUNT, "198130878")])])}
      />
    )
    writeText.mockClear()

    const tooltip = await hoverPosition(await screen.findByText(byWholeText("Borrowed")))
    expect(textOf(tooltip)).toBe("Borrowed from Ledger")
    fireEvent.click(within(tooltip).getByRole("button"))

    expect(writeText.mock.calls).toEqual([[SECOND_ACCOUNT]])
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

  it.each(["own", "lent"] as const)(
    "keeps the %s deposit limit in the last column",
    (ownership) => {
      navigation.selectedAccount = { address: ADDRESS }
      render(
        <TokenBalances
          tokenId={token.id}
          balances={toBalances([
            deposit(OPEN_HOTKEY, "300000000", "100000000", "100000000", ownership),
          ])}
        />
      )

      const limit = screen.getByText(/Daily limit/)
      const row = limit.closest(".grid")
      expect(row?.children).toHaveLength(3)
      expect(row?.children[2].contains(limit)).toBe(true)
    }
  )

  it("keeps a borrowed limit next to its title and the amount on the right", () => {
    const { container } = render(
      <TokenBalancesDetailRow
        row={{
          key: "gamma-borrowed",
          title: "Borrowed",
          gammaPosition: { kind: "borrowed", address: CONTACT },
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

    const [title, amount] = [...(container.firstElementChild?.children ?? [])]
    expect(textOf(title)).toContain("Daily limit: 0.1 بSN53")
    expect(title.classList).toContain("col-span-2")
    expect(textOf(amount)).not.toContain("Daily limit")
  })

  it("hides a spend limit with the other balances", () => {
    settings.hideBalances = true
    try {
      render(
        <TokenBalancesDetailRow
          row={{
            key: "gamma-borrowed",
            title: "Borrowed",
            gammaPosition: { kind: "borrowed", address: CONTACT },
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
  const LENT_DEPOSIT = deposit(LENT_HOTKEY, "200000000", "200000000", null, "lent")

  it.each([
    [
      "borrowed credits excluded from both columns",
      [held("120000000"), borrowed(CONTACT, "165100000")],
      ["", "0.12 بSN53A$0.18"],
    ],
    ["held gamma alone as available", [held("300000000")], ["", "0.3 بSN53A$0.45"]],
    [
      "own deposits separately from held gamma",
      [OWN_DEPOSIT, held("300000000")],
      ["0.1548 بSN53A$0.23", "0.3 بSN53A$0.45"],
    ],
    [
      "lent and own deposits together",
      [OWN_DEPOSIT, LENT_DEPOSIT],
      ["0.3548 بSN53A$0.53", "0 بSN53A$0.00"],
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
