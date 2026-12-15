import type { ChaindataProvider } from "@talismn/chaindata-provider"
import { parseMetadataRpc, toHex } from "@talismn/scale"
import { BehaviorSubject, of, ReplaySubject } from "rxjs"
import { afterEach, assert, expect, it, vi } from "vitest"

import { BalancesProvider } from "../../BalancesProvider"
import { getRawTotalPlanck } from "../../classes"
import { getMiniMetadatas, getSpecVersion } from "../../getMiniMetadatas"
import { SubNativeBalanceModule } from "../substrate-native"
import { fixtureHex } from "./__fixtures__"
import { fakeGammaChain, fifteenGammaAccounts } from "./__fixtures__/fakeGammaChain"
import { getMiniMetadata } from "./getMiniMetadata"

vi.mock("../../getMiniMetadatas", () => ({ getSpecVersion: vi.fn(), getMiniMetadatas: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it.each(["version", "metadata"])(
  "recovers TAO and Gamma after repeated startup %s failures",
  async (failure) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] })
    const networkId = `bittensor-${failure}`
    const network = { id: networkId, platform: "polkadot", account: "*25519", specVersion: 498 }
    const tao = {
      id: `${networkId}:substrate-native`,
      networkId,
      platform: "polkadot",
      type: "substrate-native",
    }
    const gamma = {
      id: `${networkId}:substrate-gamma:51`,
      networkId,
      platform: "polkadot",
      type: "substrate-gamma",
      netuid: 51,
    }
    const chaindata = {
      getNetworksMapById$: () => of({ [networkId]: network }),
      getNetworkById$: () => new BehaviorSubject(network),
      getTokensMapById$: () => of({ [tao.id]: tao, [gamma.id]: gamma }),
      miniMetadatasMapById$: of({}),
    } as unknown as ChaindataProvider

    const args = { networkId, specVersion: 498, metadataRpc: fixtureHex("metadata-498.scale.gz") }
    vi.mocked(getSpecVersion).mockResolvedValue(498)
    vi.mocked(getMiniMetadatas).mockResolvedValue([
      SubNativeBalanceModule.getMiniMetadata(args),
      getMiniMetadata(args),
    ])
    const failing = failure === "version" ? vi.mocked(getSpecVersion) : vi.mocked(getMiniMetadatas)
    for (let i = 0; i < 3; i++) failing.mockRejectedValueOnce(new Error("offline"))

    const address = fifteenGammaAccounts().funders[0]
    const chain = fakeGammaChain({ held: { [`51:${address}`]: 10n } })
    const account = parseMetadataRpc(args.metadataRpc).builder.buildStorage("System", "Account")
    const key = account.keys.enc(address)
    const value = toHex(
      account.value.enc({
        nonce: 0,
        consumers: 0,
        providers: 1,
        sufficients: 0,
        data: { free: 5n, reserved: 0n, frozen: 0n, flags: 0n },
      })
    )
    const subscribe = chain.connector.subscribe
    chain.connector.subscribe = async (...params) => {
      const [, method, , [keys], callback] = params
      if (method !== "state_subscribeStorage" || !Array.isArray(keys) || !keys.includes(key))
        return subscribe(...params)
      const changes = keys.map((k) => [k, k === key ? value : null])
      queueMicrotask(() => callback(null, { changes }))
      return () => {}
    }
    const storageWrites = vi.spyOn(ReplaySubject.prototype, "next")
    const provider = new BalancesProvider(chaindata, { substrate: chain.connector })
    const storage = storageWrites.mock.contexts[0]
    storageWrites.mockRestore()
    assert.instanceOf(storage, ReplaySubject)
    let totals = {}
    const sub = provider
      .getBalances$({ [tao.id]: [address], [gamma.id]: [address] })
      .subscribe(({ balances }) => {
        totals = Object.fromEntries(balances.map((b) => [b.tokenId, getRawTotalPlanck(b)]))
      })
    await vi.advanceTimersByTimeAsync(30_000)
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
    await vi.advanceTimersByTimeAsync(200)
    expect(storage.observed).toBe(true)
    sub.unsubscribe()
    await vi.advanceTimersByTimeAsync(0)
    expect(totals).toEqual({ [tao.id]: 5n, [gamma.id]: 10n })
    expect(failing).toHaveBeenCalledTimes(4)
    expect(storage.observed).toBe(false)
  }
)
