import {
  type SubGammaToken,
  type SubNativeToken,
  subGammaTokenId,
  subNativeTokenId,
} from "@talismn/chaindata-provider"
import {
  fetchTokenRates,
  getGammaTokenRates,
  type TokenRates,
  type TokenRatesList,
} from "@talismn/token-rates"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Balance } from "../../classes/Balance"
import { Balances } from "../../classes/Balances"
import type { BalanceJson } from "../../types"
import { toGammaBalance } from "./deposits"

const COLDKEY = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"
const HOTKEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"

const tao = {
  id: subNativeTokenId("bittensor"),
  type: "substrate-native",
  platform: "polkadot",
  networkId: "bittensor",
  symbol: "TAO",
  decimals: 9,
  isDefault: true,
  coingeckoId: "bittensor",
} as SubNativeToken

const gamma = {
  id: subGammaTokenId("bittensor", 25),
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 25,
  symbol: "אSN25",
  decimals: 9,
  isDefault: true,
  isTransferable: false,
} as SubGammaToken

describe("gamma credits in fiat totals", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("count a lent deposit at the fetched rates in the total and the unavailable sums, not the transferable one", async () => {
    // coingecko rows per requested id and currency: [price, market cap, 24h change]
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ json: () => Promise.resolve([[[300, null, null]]]) })
    )
    const tokens = { [tao.id]: tao, [gamma.id]: gamma }
    const fetchedRates = await fetchTokenRates(tokens, ["usd"], { apiUrl: "https://rates.test" })
    const tokenRates = { ...fetchedRates, ...getGammaTokenRates(tokens, fetchedRates) }

    const gammaJson = toGammaBalance({
      address: COLDKEY,
      tokenId: gamma.id,
      funded: [
        {
          hotkey: HOTKEY,
          coldkey: COLDKEY,
          balance: 2_500_000_000n,
          spendable: 0n,
          dailySpendCap: 0n,
        },
      ],
      owners: new Map(),
      borrowed: null,
    })
    if (!gammaJson) throw new Error("expected a balance")
    const taoJson = {
      source: "substrate-native",
      status: "live",
      address: COLDKEY,
      networkId: "bittensor",
      tokenId: tao.id,
      value: "10000000000",
    } as BalanceJson

    const balances = new Balances([new Balance(taoJson), new Balance(gammaJson)], {
      tokens,
      tokenRates,
    })

    const { total, unavailable, transferable } = balances.sum.fiat("usd")
    expect({ total, unavailable, transferable }).toEqual({
      total: 3002.5,
      unavailable: 2.5,
      transferable: 3000,
    })
  })

  it("count a lender's own deposit as transferable, its lent ones as unavailable, and never a borrower's borrowed gamma", async () => {
    const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
    const BORROWER_A = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
    const BORROWER_B = "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD"
    const deposit = (hotkey: string, balance: bigint) => ({
      hotkey,
      coldkey: LENDER,
      balance,
      spendable: balance,
      dailySpendCap: null,
    })
    const tokens = { [gamma.id]: gamma }
    const tokenRates: TokenRatesList = { [gamma.id]: { usd: { price: 1 } } as TokenRates }

    const lender = toGammaBalance({
      address: LENDER,
      tokenId: gamma.id,
      funded: [
        deposit(LENDER, 204530599n),
        deposit(BORROWER_A, 198130878n),
        deposit(BORROWER_B, 198302656n),
      ],
      owners: new Map(),
      borrowed: null,
    })
    const borrower = toGammaBalance({
      address: BORROWER_A,
      tokenId: gamma.id,
      funded: [],
      owners: new Map(),
      borrowed: deposit(BORROWER_A, 198130878n),
    })
    if (!lender || !borrower) throw new Error("expected balances")

    const sumOf = (json: BalanceJson) => {
      const { total, unavailable, transferable } = new Balances([new Balance(json)], {
        tokens,
        tokenRates,
      }).sum.fiat("usd")
      return { total, unavailable, transferable }
    }

    expect(sumOf(lender)).toEqual({
      total: 0.600964133,
      unavailable: 0.396433534,
      transferable: 0.204530599,
    })
    expect(sumOf(borrower)).toEqual({ total: 0, unavailable: 0, transferable: 0 })
    expect(borrower.values.map(({ type }) => type)).toEqual(["extra"])
  })

  it("count held gamma and an own deposit in the total and the available sum", () => {
    const json = toGammaBalance({
      address: COLDKEY,
      tokenId: gamma.id,
      funded: [
        {
          hotkey: HOTKEY,
          coldkey: COLDKEY,
          balance: 2_000_000_000n,
          spendable: 2_000_000_000n,
          dailySpendCap: null,
        },
      ],
      owners: null,
      borrowed: null,
      held: 500_000_000n,
    })
    if (!json) throw new Error("expected a balance")
    const tokenRates: TokenRatesList = { [gamma.id]: { usd: { price: 2 } } as TokenRates }

    const { total, unavailable, transferable } = new Balances([new Balance(json)], {
      tokens: { [gamma.id]: gamma },
      tokenRates,
    }).sum.fiat("usd")

    expect({ total, unavailable, transferable }).toEqual({
      total: 5,
      unavailable: 0,
      transferable: 5,
    })
  })
})
