import type { BalanceJson } from "@talismn/balances"
import { describe, expect, it, vi } from "vitest"

import { gatherTvlInputs } from "./gather"

const { LENDER, BORROWER, SN51 } = vi.hoisted(() => ({
  LENDER: "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP",
  BORROWER: "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C",
  SN51: "bittensor:substrate-gamma:51",
}))

vi.mock("../../keyring/store", () => ({
  keyringStore: {
    getAccounts: async () => [
      { address: LENDER, type: "keypair", createdAt: 0 },
      { address: BORROWER, type: "keypair", createdAt: 0 },
    ],
    getMnemonics: async () => [],
  },
}))
vi.mock("../../../rpcs/chaindata", () => ({
  chaindataProvider: {
    getNetworks: async () => [],
    getTokensMapById: async () => ({
      [SN51]: {
        id: SN51,
        type: "substrate-gamma",
        platform: "polkadot",
        networkId: "bittensor",
        netuid: 51,
        symbol: "تSN51",
        decimals: 9,
      },
    }),
  },
}))
vi.mock("../../chaindata/store.activeNetworks", () => ({
  activeNetworksStore: { get: async () => ({}) },
  isNetworkActive: () => true,
}))
vi.mock("../../tokenRates", async () => ({
  tokenRatesStore: {
    storage$: new (await import("rxjs")).BehaviorSubject({
      tokenRates: { [SN51]: { usd: { price: 1 } } },
    }),
  },
}))
vi.mock("../../app/store.settings", () => ({
  settingsStore: { get: async () => ({ selectedCurrency: "usd" }) },
}))
vi.mock("../../app/store.quickUnlock", () => ({
  quickUnlockStore: { get: async () => ({}) },
  isCompleteEnrollment: () => false,
}))
vi.mock("../store.lifecycle", () => ({
  analyticsLifecycleStore: { get: async () => ({ installedAt: null }) },
}))

const gammaBalance = (address: string, values: BalanceJson["values"]) =>
  ({
    source: "substrate-gamma",
    status: "live",
    address,
    networkId: "bittensor",
    tokenId: SN51,
    values,
  }) as BalanceJson

/** "free": on the account's own key; "reserved": lent */
const deposit = (hotkey: string, amount: string, type: "free" | "reserved") => ({
  type,
  label: `gamma-deposit:${hotkey}`,
  amount,
  meta: { type: "gamma-deposit", hotkey, spendable: amount, dailySpendCap: null },
})

describe("gatherTvlInputs", () => {
  it("counts a lender's own and lent gamma and never a borrower's borrowed gamma", async () => {
    const { holdings } = await gatherTvlInputs("daily", {
      status: "live",
      failedBalanceIds: [],
      balances: [
        gammaBalance(LENDER, [
          deposit(LENDER, "204530599", "free"),
          deposit(BORROWER, "198130878", "reserved"),
          deposit("5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD", "198302656", "reserved"),
        ]),
        gammaBalance(BORROWER, [
          {
            type: "extra",
            label: `gamma-borrowed:${LENDER}`,
            amount: "198130878",
            meta: {
              type: "gamma-borrowed",
              lender: LENDER,
              spendable: "198130878",
              dailySpendCap: null,
            },
          },
        ]),
      ],
    })

    expect(holdings).toEqual([
      {
        owner: "owned",
        tokenId: SN51,
        networkId: "bittensor",
        coingeckoId: null,
        usd: 0.600964133,
        stakedUsd: 0,
      },
    ])
  })
})
