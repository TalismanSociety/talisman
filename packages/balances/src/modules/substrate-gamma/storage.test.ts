import { describe, expect, it } from "vitest"

import { fixtureHex } from "./__fixtures__"
import { type ChainDeposit, fakeGammaChain } from "./__fixtures__/fakeGammaChain"
import { getMiniMetadata } from "./getMiniMetadata"
import { type GammaPair, watchGammaStorage } from "./storage"

// the operator's finney accounts on subnet 51: every key is linked to no coldkey
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const BORROWER = "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C"
/** a key outside the request, linked to SINGLE */
const API_KEY = "5ExmGpDd1cziNENNaogDUA6RCNUvtp3aGjag53KRGEUokHns"
const SINGLE = "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3"

const DEPOSITS: ChainDeposit[] = [
  { netuid: 51, hotkey: LENDER, coldkey: LENDER, balance: 204530599n },
  { netuid: 51, hotkey: BORROWER, coldkey: LENDER, balance: 198130878n },
  { netuid: 51, hotkey: API_KEY, coldkey: LENDER, balance: 198302656n },
]

const PAIRS: GammaPair[] = [LENDER, BORROWER].map((account) => ({ netuid: 51, account }))

const METADATA = getMiniMetadata({
  networkId: "bittensor",
  specVersion: 498,
  metadataRpc: fixtureHex("metadata-498.scale.gz"),
}).data as `0x${string}`

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

describe("watchGammaStorage", () => {
  it("emits nothing for a changed funder index until stage 2 has read the new key's owner", async () => {
    const chain = fakeGammaChain({ deposits: DEPOSITS.slice(0, 2), owners: { [API_KEY]: SINGLE } })
    const emits: unknown[] = []
    const subscription = watchGammaStorage(
      { connector: chain.connector, networkId: "bittensor", metadataRpc: METADATA },
      PAIRS
    ).subscribe(({ fundedKeys, owners }) =>
      emits.push([fundedKeys.get(`51:${LENDER}`), owners && Object.fromEntries(owners)])
    )
    await settle()
    chain.takeRequests()

    chain.set({ deposits: DEPOSITS })
    await settle()

    expect(emits).toEqual([
      [[LENDER, BORROWER], { [LENDER]: null, [BORROWER]: null }],
      [[LENDER, BORROWER, API_KEY], { [LENDER]: null, [BORROWER]: null, [API_KEY]: SINGLE }],
    ])
    expect(chain.takeRequests()).toEqual([
      [
        "state_subscribeStorage",
        `funded keys 51 ${LENDER}`,
        `funded keys 51 ${BORROWER}`,
        `deposit 51 ${LENDER}`,
        `deposit 51 ${BORROWER}`,
        `held 51 ${LENDER}`,
        `held 51 ${BORROWER}`,
        `deposit 51 ${API_KEY}`,
        `owner ${LENDER}`,
        `owner ${BORROWER}`,
        `owner ${API_KEY}`,
      ],
      ["state_unsubscribeStorage"],
    ])
    subscription.unsubscribe()
  })
})
