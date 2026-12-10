import type { Account } from "@core/domains/keyring/exports"
import { Balance, type BalanceJson, Balances } from "@talismn/balances"
import type { Network } from "@talismn/chaindata-provider"
import { describe, expect, it, vi } from "vitest"

import { shouldDisplayBalance } from "../useDisplayBalances"

vi.mock("@ui/state/portfolio", () => ({}))
vi.mock("@ui/state/chaindata", () => ({}))

const BORROWER = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"

const bittensor = {
  id: "bittensor",
  platform: "polkadot",
  account: "*25519",
  genesisHash: "0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03",
} as unknown as Network
const account = { address: BORROWER, type: "keypair" } as Account

const gammaBalance = (values: BalanceJson["values"]) =>
  new Balance({
    source: "substrate-gamma",
    status: "live",
    address: BORROWER,
    networkId: "bittensor",
    tokenId: "bittensor:substrate-gamma:51",
    values,
  } as BalanceJson)

const isShown = (balance: Balance) =>
  shouldDisplayBalance([account], { bittensor }, new Balances([balance]))(balance)

describe("portfolio display balances", () => {
  it("shows a gamma balance that holds only borrowed gamma", () => {
    expect(
      isShown(
        gammaBalance([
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
        ])
      )
    ).toBe(true)
  })

  it("hides an empty gamma balance", () => {
    expect(isShown(gammaBalance([]))).toBe(false)
  })
})
