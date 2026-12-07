import type { GasCost, LiFiStep, Route, RoutesResponse, Token } from "@lifi/types"
import { of } from "rxjs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getShortfall } from "../../hooks/quote-sorting"
import type { BaseQuote, QuoteLeg, QuoteParams } from "../common.swap-module"
import { TALISMAN_FEE_NAME } from "../helpers"

const ALICE = "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A"
const BOB = "0x1111111111111111111111111111111111111111"
const PLACEHOLDER = "0x70045A9F59A354550EC0272f73AAe03B01Fb8a7a"
const DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE"
const ZERO = "0x0000000000000000000000000000000000000000"

const token = (address: string, chainId: number, symbol: string, decimals: number): Token => ({
  address,
  chainId,
  symbol,
  decimals,
  name: symbol,
  priceUSD: "0",
})

const USDT = token("0xdAC17F958D2ee523a2206206994597C13D831ec7", 1, "USDT", 6)
const SKYAI = token("0x92aa03137385F18539301349dcfC9EbC923fFb10", 56, "SKYAI", 18)
const TRUMP = token("0x4eA98c1999575aaadfb38237Dd015c5E773F75a2", 56, "TRUMP", 9)
const BASE_ETH = token(ZERO, 8453, "ETH", 18)
const ARB = token("0x912CE59144191C1204E64559FE8253a0e49E6548", 42161, "ARB", 18)
const ETH = token(ZERO, 1, "ETH", 18)
const BNB = token(ZERO, 56, "BNB", 18)

const USDT_ID = `1:evm-erc20:${USDT.address.toLowerCase()}`
const SKYAI_ID = `56:evm-erc20:${SKYAI.address.toLowerCase()}`
const TRUMP_ID = `56:evm-erc20:${TRUMP.address.toLowerCase()}`
const BASE_ETH_ID = "8453:evm-native"
const ARB_ID = `42161:evm-erc20:${ARB.address.toLowerCase()}`

type StepSpec = {
  tool: string
  name: string
  from: Token
  to: Token
  fromAmount: string
  toAmount: string
  toAmountMin: string
  fromAddress: string
  toAddress: string
  gas: { amount: string; token: Token }
  feeCosts?: {
    name: string
    amount: string
    included: boolean
    token: Token
    percentage?: string
    feeSplit?: { lifiFee: string; integratorFee: string }
  }[]
  executionDuration: number
}

const step = (id: string, spec: StepSpec): LiFiStep =>
  ({
    id,
    type: "lifi",
    tool: spec.tool,
    toolDetails: { key: spec.tool, name: spec.name, logoURI: `https://icons/${spec.tool}.svg` },
    action: {
      fromToken: spec.from,
      fromAmount: spec.fromAmount,
      toToken: spec.to,
      fromChainId: spec.from.chainId,
      toChainId: spec.to.chainId,
      slippage: 0.005,
      fromAddress: spec.fromAddress,
      toAddress: spec.toAddress,
    },
    estimate: {
      tool: spec.tool,
      approvalAddress: DIAMOND,
      toAmountMin: spec.toAmountMin,
      toAmount: spec.toAmount,
      fromAmount: spec.fromAmount,
      feeCosts: spec.feeCosts ?? [],
      gasCosts: [spec.gas],
      executionDuration: spec.executionDuration,
    },
    includedSteps: [],
  }) as unknown as LiFiStep

const route = (id: string, steps: LiFiStep[], fromAddress: string, toAddress: string): Route => {
  const first = steps[0]
  const last = steps[steps.length - 1]
  return {
    id,
    fromChainId: first.action.fromChainId,
    toChainId: last.action.toChainId,
    fromAmount: first.action.fromAmount,
    fromAmountUSD: "0",
    toAmount: last.estimate.toAmount,
    toAmountMin: last.estimate.toAmountMin,
    toAmountUSD: "0",
    fromToken: first.action.fromToken,
    toToken: last.action.toToken,
    fromAddress,
    toAddress,
    containsSwitchChain: steps.length > 1,
    steps,
    insurance: { state: "NOT_INSURABLE", feeAmountUsd: "0" },
    tags: [],
  } as unknown as Route
}

/** USDT on Ethereum bridged to SKYAI on BNB Chain, then swapped to TRUMP (li.quest, 2026-10-28) */
const usdtToTrump = (fromAddress = ALICE, toAddress = BOB) =>
  route(
    "7a9a1eac",
    [
      step("7a9a1eac:0", {
        tool: "lifiIntents",
        name: "LI.FI Intents",
        from: USDT,
        to: SKYAI,
        fromAmount: "100000000",
        toAmount: "2819605417939463473599",
        toAmountMin: "2819605417939463473599",
        fromAddress,
        toAddress: fromAddress,
        feeCosts: [
          {
            name: "LIFI Fixed Fee",
            amount: "450000",
            included: true,
            token: USDT,
            feeSplit: { lifiFee: "250000", integratorFee: "200000" },
          },
        ],
        gas: { amount: "27589130120000", token: ETH },
        executionDuration: 22,
      }),
      step("7a9a1eac:1", {
        tool: "fly",
        name: "Fly",
        from: SKYAI,
        to: TRUMP,
        fromAmount: "2819605417939463473599",
        toAmount: "15863223449369",
        toAmountMin: "15783907332122",
        fromAddress,
        toAddress,
        gas: { amount: "477658000000000", token: BNB },
        executionDuration: 0,
      }),
    ],
    fromAddress,
    toAddress
  )

/** ETH on Base bridged to ARB on Arbitrum in one step (li.quest, 2026-10-28) */
const ethToArb = (fromAddress = ALICE, toAddress = BOB) =>
  route(
    "6d0b71f3",
    [
      step("6d0b71f3:0", {
        tool: "layerswap",
        name: "Layerswap",
        from: BASE_ETH,
        to: ARB,
        fromAmount: "20000000000000000",
        toAmount: "278703679566505460000",
        toAmountMin: "277310161168672900000",
        fromAddress,
        toAddress,
        feeCosts: [
          { name: "LIFI Fixed Fee", amount: "50000000000000", included: true, token: BASE_ETH },
          { name: "LayerSwap fee", amount: "6500000000000", included: true, token: BASE_ETH },
        ],
        gas: { amount: "1500000000000", token: BASE_ETH },
        executionDuration: 7,
      }),
    ],
    fromAddress,
    toAddress
  )

const usdtToTrumpInOneStep = () =>
  route(
    "direct",
    [
      step("direct:0", {
        tool: "lifiIntents",
        name: "LI.FI Intents",
        from: USDT,
        to: TRUMP,
        fromAmount: "100000000",
        toAmount: "15863223449369",
        toAmountMin: "15783907332122",
        fromAddress: ALICE,
        toAddress: BOB,
        gas: { amount: "27589130120000", token: ETH },
        executionDuration: 22,
      }),
    ],
    ALICE,
    BOB
  )

const skyaiToTrump = (fromAmount: string, toAmountMin: string) =>
  route(
    "fresh",
    [
      step("fresh:0", {
        tool: "fly",
        name: "Fly",
        from: SKYAI,
        to: TRUMP,
        fromAmount,
        toAmount: toAmountMin,
        toAmountMin,
        fromAddress: ALICE,
        toAddress: BOB,
        gas: { amount: "477658000000000", token: BNB },
        executionDuration: 0,
      }),
    ],
    ALICE,
    BOB
  )

const withStep = (
  base: Route,
  index: number,
  patch: (step: LiFiStep) => Partial<LiFiStep> & { action: Partial<LiFiStep["action"]> }
): Route => ({
  ...base,
  steps: base.steps.map((step, i) => (i === index ? (patch(step) as LiFiStep) : step)),
})

const network = (id: string, name: string) => ({
  id,
  name,
  platform: "ethereum",
  nativeTokenId: `${id}:evm-native`,
})
const networks: Record<string, ReturnType<typeof network>> = {
  "1": network("1", "Ethereum"),
  "56": network("56", "BNB Chain"),
  "8453": network("8453", "Base"),
  "42161": network("42161", "Arbitrum"),
}

const erc20 = (id: string, token: Token) => ({
  id,
  type: "evm-erc20",
  networkId: String(token.chainId),
  contractAddress: token.address,
  decimals: token.decimals,
  symbol: token.symbol,
})
const native = (id: string, token: Token) => ({
  id,
  type: "evm-native",
  networkId: String(token.chainId),
  decimals: token.decimals,
  symbol: token.symbol,
})
const tokens: Record<string, unknown> = {
  [USDT_ID]: erc20(USDT_ID, USDT),
  [SKYAI_ID]: erc20(SKYAI_ID, SKYAI),
  [TRUMP_ID]: erc20(TRUMP_ID, TRUMP),
  [BASE_ETH_ID]: native(BASE_ETH_ID, BASE_ETH),
  [ARB_ID]: erc20(ARB_ID, ARB),
  "1:evm-native": native("1:evm-native", ETH),
  "56:evm-native": native("56:evm-native", BNB),
}

const mockLifiGetRoutes = vi.fn()
const mockGetStepTransaction = vi.fn()
const mockPrepare = vi.fn()
const mockGetGasPrice = vi.fn()
const mockFindEvmClient = vi.fn()
const mockGetToken$ = vi.fn((tokenId: string) => of(tokens[tokenId] ?? null))
const mockGetNetworksMapById$ = vi.fn(() => of(networks))

vi.mock("@lifi/sdk", () => ({
  createClient: vi.fn(() => ({})),
  getRoutes: (_client: unknown, ...args: unknown[]) => mockLifiGetRoutes(...args),
  getStepTransaction: (_client: unknown, step: LiFiStep) => mockGetStepTransaction(step),
  getTokens: vi.fn().mockResolvedValue({
    tokens: { "1": [USDT], "56": [TRUMP, BNB], "8453": [BASE_ETH], "42161": [ARB] },
  }),
  getToken: vi.fn(),
  ChainType: { EVM: "EVM", SVM: "SVM" },
}))

vi.mock("@core/domains/app/store.remoteConfig", () => ({
  remoteConfigStore: {
    get: vi.fn().mockResolvedValue({
      lifi: { solanaChainId: 1151111081099710 },
      lifiTalismanTokens: [],
      lifiCustomFeeTokens: {},
    }),
  },
}))

vi.mock("../evm-gas-check", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../evm-gas-check")>()),
  prepareTransactionRequestWithGasCheck: (...args: unknown[]) => mockPrepare(...args),
}))

vi.mock("@ui/domains/Ethereum/usePublicClient", () => ({
  getExtensionPublicClient: vi.fn(),
}))

vi.mock("../evm-network", () => ({
  findEvmPublicClient: (networkId: string) => mockFindEvmClient(networkId),
}))

vi.mock("@ui/state/chaindata", () => ({
  getNetworkById$: vi.fn(() => of(null)),
  getNetworksMapById$: () => mockGetNetworksMapById$(),
  getToken$: (tokenId: string) => mockGetToken$(tokenId),
  getTokensMap$: vi.fn(() => of(tokens)),
}))

const { lifiSwapModule: lifiPageModule } = await import("../lifi-swap-module")
const { uiSwapEnv, withSwapEnv } = await import("../../swapEnv.ui")
const lifiSwapModule = withSwapEnv(lifiPageModule, uiSwapEnv)

const signal = new AbortController().signal

const quotesFor = async (
  routes: Route[],
  params: Partial<QuoteParams> = {}
): Promise<BaseQuote[]> => {
  mockLifiGetRoutes.mockResolvedValueOnce({
    routes,
    unavailableRoutes: { failed: [], filteredOut: [] },
  } satisfies RoutesResponse)
  const result = await lifiSwapModule.getQuote(
    {
      fromTokenId: USDT_ID,
      toTokenId: TRUMP_ID,
      fromAmount: 100_000_000n,
      fromAddress: ALICE,
      toAddress: BOB,
      input: "exact",
      ...params,
    },
    signal
  )
  return result === null ? [] : Array.isArray(result) ? result : [result]
}

const legData = (leg: QuoteLeg) => leg.data as Route & { stepIndex: number; stepCount: number }

beforeEach(async () => {
  mockLifiGetRoutes.mockReset()
  mockGetStepTransaction.mockReset()
  mockPrepare.mockReset()
  mockGetGasPrice.mockReset().mockResolvedValue(1_000_000_000n)
  mockFindEvmClient.mockReset().mockImplementation(async (networkId: string) => ({
    getGasPrice: () => mockGetGasPrice(networkId),
  }))
  mockGetToken$.mockClear()
  mockGetNetworksMapById$.mockReturnValue(of(networks))
  await lifiSwapModule.getFromAssets(signal)
})

describe("LI.FI multi-step routes", () => {
  it("quotes a two-step route as two legs the user's account chains", async () => {
    const [quote] = await quotesFor([usdtToTrump()])

    expect(quote.subProtocol).toBe("lifiIntents+fly")
    expect(quote.inputAmountBN).toBe(100_000_000n)
    expect(quote.outputAmountBN).toBe(15_783_907_332_122n)
    expect(quote.timeInSec).toBe(22)
    expect(quote.legs).toHaveLength(2)

    const [bridge, swap] = quote.legs
    expect(bridge).toMatchObject({
      protocol: "lifi",
      fromTokenId: USDT_ID,
      toTokenId: SKYAI_ID,
      signer: ALICE,
      recipient: ALICE,
      inputAmount: 100_000_000n,
      outputAmount: 2_819_605_417_939_463_473_599n,
      timeInSec: 22,
    })
    expect(swap).toMatchObject({
      protocol: "lifi",
      fromTokenId: SKYAI_ID,
      toTokenId: TRUMP_ID,
      signer: ALICE,
      recipient: BOB,
      inputAmount: 2_819_605_417_939_463_473_599n,
      outputAmount: 15_783_907_332_122n,
      timeInSec: 0,
    })
    expect(bridge.fees.map((fee) => fee.name)).toEqual([TALISMAN_FEE_NAME, "Gas"])
    expect(swap.fees.map((fee) => fee.name)).toEqual(["Gas"])

    expect(legData(bridge)).toMatchObject({ stepIndex: 0, stepCount: 2, toToken: SKYAI })
    expect(legData(bridge).steps.map((step) => step.tool)).toEqual(["lifiIntents"])
    expect(legData(swap)).toMatchObject({
      stepIndex: 1,
      stepCount: 2,
      fromChainId: 56,
      fromAmount: "2819605417939463473599",
      toAmountMin: "15783907332122",
      fromAddress: ALICE,
      toAddress: BOB,
    })
    expect(legData(swap).steps.map((step) => step.tool)).toEqual(["fly"])
  })

  it("quotes a single-step route as one leg, as before", async () => {
    const [quote] = await quotesFor([ethToArb()], {
      fromTokenId: BASE_ETH_ID,
      toTokenId: ARB_ID,
      fromAmount: 20_000_000_000_000_000n,
    })

    expect(quote.subProtocol).toBe("layerswap")
    expect(quote.legs).toHaveLength(1)
    expect(quote.legs[0]).toMatchObject({
      fromTokenId: BASE_ETH_ID,
      toTokenId: ARB_ID,
      signer: ALICE,
      recipient: BOB,
      inputAmount: 20_000_000_000_000_000n,
      outputAmount: 277_310_161_168_672_900_000n,
    })
    expect(quote.maxNativeTokenGasBuffer).toBe("1500000000000")
    expect(legData(quote.legs[0])).toMatchObject({ stepIndex: 0, stepCount: 1 })
  })

  it("keeps only single-step routes while no account is chosen", async () => {
    const quotes = await quotesFor(
      [usdtToTrump(PLACEHOLDER, PLACEHOLDER), ethToArb(PLACEHOLDER, PLACEHOLDER)],
      {
        fromAddress: null,
        toAddress: null,
      }
    )

    expect(quotes.map((quote) => quote.subProtocol)).toEqual(["layerswap"])
  })

  it.each([
    [
      "an intermediate step pays someone else",
      withStep(usdtToTrump(), 0, (s) => ({ ...s, action: { ...s.action, toAddress: BOB } })),
    ],
    [
      "the last step pays someone else",
      withStep(usdtToTrump(), 1, (s) => ({ ...s, action: { ...s.action, toAddress: ALICE } })),
    ],
    [
      "a step is signed by someone else",
      withStep(usdtToTrump(), 1, (s) => ({ ...s, action: { ...s.action, fromAddress: BOB } })),
    ],
    [
      "the intermediate token is native",
      withStep(usdtToTrump(), 0, (s) => ({ ...s, action: { ...s.action, toToken: BNB } })),
    ],
    [
      "the steps do not chain",
      withStep(usdtToTrump(), 1, (s) => ({ ...s, action: { ...s.action, fromToken: TRUMP } })),
    ],
    [
      "the route has more than three steps",
      { ...usdtToTrump(), steps: [...usdtToTrump().steps, ...usdtToTrump().steps] },
    ],
  ])("drops a multi-step route when %s", async (_, broken) => {
    expect(await quotesFor([broken, ethToArb()])).toHaveLength(1)
  })

  it("drops a multi-step route through a token the wallet does not know", async () => {
    const unknown = { ...SKYAI, address: "0x00000000000000000000000000000000000000aa" }
    const viaUnknown = withStep(
      withStep(usdtToTrump(), 0, (s) => ({ ...s, action: { ...s.action, toToken: unknown } })),
      1,
      (s) => ({ ...s, action: { ...s.action, fromToken: unknown } })
    )
    expect(await quotesFor([viaUnknown])).toEqual([])
    expect(mockGetToken$).toHaveBeenCalledWith(`56:evm-erc20:${unknown.address}`)
  })

  it("drops a multi-step route through a network the wallet does not know", async () => {
    const { "56": _, ...withoutBnb } = networks
    mockGetNetworksMapById$.mockReturnValue(of(withoutBnb))
    expect(await quotesFor([usdtToTrump()])).toEqual([])
  })
})

describe("LI.FI quote fees", () => {
  it("lists LI.FI's fee, which holds the Talisman fee, once", async () => {
    // Shape of a live li.quest quote for integrator "talisman" with fee 0.002 (2026-11-25): one
    // included "LIFI Fixed Fee" of 0.45% of the input, 0.25% to LI.FI and 0.2% to Talisman
    const [direct] = usdtToTrumpInOneStep().steps
    direct.estimate.feeCosts = [
      {
        name: "LIFI Fixed Fee",
        description: "Fixed LIFI fee, independent of any other fee",
        percentage: "0.0045",
        token: USDT,
        amount: "450000",
        amountUSD: "0.45",
        included: true,
        feeSplit: { lifiFee: "250000", integratorFee: "200000" },
      },
    ]
    const [quote] = await quotesFor([route("direct", [direct], ALICE, BOB)])

    expect(
      quote.fees.map(({ name, tokenId, amount, additional }) => ({
        name,
        tokenId,
        amount: amount.toString(),
        additional,
      }))
    ).toEqual([
      { name: TALISMAN_FEE_NAME, tokenId: USDT_ID, amount: "0.45", additional: false },
      { name: "Gas", tokenId: "1:evm-native", amount: "0.00002758913012", additional: undefined },
    ])
    expect(quote.talismanFee).toBe(0.0045)
  })
})

describe("LI.FI gas", () => {
  // Shape of a live li.quest quote for 10 USDT on Ethereum to BNB through Relay (2026-12-03): LI.FI
  // priced the 216000 gas at 38.569 gwei while the network asked 6.8423 gwei
  const relayGas = () => {
    const [direct] = usdtToTrumpInOneStep().steps
    direct.estimate.gasCosts = [
      {
        type: "SEND",
        price: "38569000000",
        estimate: "216000",
        limit: "459000",
        amount: "8331000000000000",
        amountUSD: "12.74",
        token: ETH,
      },
    ]
    return route("direct", [direct], ALICE, BOB)
  }
  const gasOf = (quote: BaseQuote) =>
    quote.fees.find((fee) => fee.name === "Gas")?.amount.toString()

  it("prices LI.FI's gas estimate at the network's live gas price", async () => {
    mockGetGasPrice.mockResolvedValue(6_842_300_000n)
    const [quote] = await quotesFor([relayGas()])

    expect(gasOf(quote)).toBe("0.0014779368")
  })

  it("keeps LI.FI's gas cost when the network's gas price cannot be read", async () => {
    mockGetGasPrice.mockRejectedValue(new Error("rpc down"))
    const [quote] = await quotesFor([relayGas()])

    expect(gasOf(quote)).toBe("0.008331")
  })

  it("keeps LI.FI's gas cost when the network's gas price takes too long", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    try {
      mockGetGasPrice.mockReturnValue(new Promise(() => {}))
      const quotes = quotesFor([relayGas()])
      await vi.advanceTimersByTimeAsync(2_000)
      const [quote] = await quotes

      expect(gasOf(quote)).toBe("0.008331")
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps LI.FI's gas cost when the network's client takes too long to find", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    try {
      mockFindEvmClient.mockReturnValue(new Promise(() => {}))
      const quotes = quotesFor([relayGas()])
      await vi.advanceTimersByTimeAsync(2_000)
      const [quote] = await quotes

      expect(gasOf(quote)).toBe("0.008331")
    } finally {
      vi.useRealTimers()
    }
  })

  it("reads no gas price once the quote is cancelled", async () => {
    const { promise: client, resolve: findClient } = Promise.withResolvers<unknown>()
    mockFindEvmClient.mockReturnValue(client)
    mockLifiGetRoutes.mockResolvedValueOnce({
      routes: [relayGas()],
      unavailableRoutes: { failed: [], filteredOut: [] },
    } satisfies RoutesResponse)
    const controller = new AbortController()
    const quote = lifiSwapModule.getQuote(
      {
        fromTokenId: USDT_ID,
        toTokenId: TRUMP_ID,
        fromAmount: 100_000_000n,
        fromAddress: ALICE,
        toAddress: BOB,
        input: "exact",
      },
      controller.signal
    )
    await vi.waitFor(() => expect(mockFindEvmClient).toHaveBeenCalled())
    controller.abort()
    findClient({ getGasPrice: () => mockGetGasPrice("1") })

    await quote
    expect(mockGetGasPrice).not.toHaveBeenCalled()
  })

  it("keeps LI.FI's gas cost when it is not a native amount of gas units", async () => {
    mockGetGasPrice.mockResolvedValue(6_842_300_000n)
    const withGas = (gas: Partial<GasCost>) => {
      const quoted = relayGas()
      const [cost] = quoted.steps[0].estimate.gasCosts ?? []
      quoted.steps[0].estimate.gasCosts = [{ ...cost, ...gas }]
      return quoted
    }

    const [noEstimate] = await quotesFor([withGas({ estimate: "0" })])
    const [fractionalEstimate] = await quotesFor([withGas({ estimate: "216000.5" })])
    const [inUsdt] = await quotesFor([withGas({ amount: "2000000", token: USDT })])

    expect(gasOf(noEstimate)).toBe("0.008331")
    expect(gasOf(fractionalEstimate)).toBe("0.008331")
    expect(gasOf(inUsdt)).toBe("2")
  })

  describe("on a route over two networks", () => {
    const pricedPerNetwork = (bscGasAmount = "100000000000000") => {
      const twoSteps = usdtToTrump()
      const [bridge, swap] = twoSteps.steps
      bridge.estimate.gasCosts = [
        {
          type: "SEND",
          price: "",
          estimate: "21000",
          limit: "",
          amount: "1",
          amountUSD: "",
          token: ETH,
        },
      ]
      swap.estimate.gasCosts = [
        {
          type: "SEND",
          price: "",
          estimate: "100000",
          limit: "",
          amount: bscGasAmount,
          amountUSD: "",
          token: BNB,
        },
      ]
      mockGetGasPrice.mockImplementation(async (networkId: string) =>
        networkId === "1" ? 7_000_000_000n : 1_000_000_000n
      )
      return twoSteps
    }

    it("prices each step's gas at its own network's price", async () => {
      const [quote] = await quotesFor([pricedPerNetwork()])

      expect(quote.legs.map((leg) => leg.fees.find((fee) => fee.gas)?.amount.toString())).toEqual([
        "0.000147",
        "0.0001",
      ])
    })

    it("asks the later leg's signer to hold LI.FI's gas cost when it is above the live one", async () => {
      const [quote] = await quotesFor([pricedPerNetwork("500000000000000")])
      const holding = {
        address: ALICE,
        tokenId: "56:evm-native",
        decimals: 18,
        transferable: 300_000_000_000_000n,
      }

      expect(quote.legs[1].fees.find((fee) => fee.gas)?.amount.toString()).toBe("0.0001")
      expect(getShortfall(quote, [holding])).toEqual({
        tokenId: "56:evm-native",
        required: 500_000_000_000_000n,
        available: 300_000_000_000_000n,
      })
    })
  })
})

describe("LI.FI leg build", () => {
  const context = { platform: "ethereum" as const }
  const prepared = { to: DIAMOND, data: "0x", value: 0n }

  type BuildOptions = {
    slippage?: number
    preparedToAmountMin?: string
    quoted?: Route
    toTokenId?: string
    module?: typeof lifiSwapModule
    legIndex?: number
    beforeBuild?: () => void
  }

  const buildSwapLeg = async (
    input: bigint,
    fresh: Route[],
    {
      slippage = 0.005,
      preparedToAmountMin,
      quoted = usdtToTrump(),
      toTokenId = TRUMP_ID,
      module = lifiSwapModule,
      legIndex = 1,
      beforeBuild,
    }: BuildOptions = {}
  ) => {
    const [quote] = await quotesFor([quoted], { toTokenId })
    const leg = quote.legs[legIndex]
    mockLifiGetRoutes.mockResolvedValueOnce({
      routes: fresh,
      unavailableRoutes: { failed: [], filteredOut: [] },
    })
    mockGetStepTransaction.mockImplementation(async (step: LiFiStep) => ({
      ...step,
      estimate: {
        ...step.estimate,
        toAmountMin: preparedToAmountMin ?? step.estimate.toAmountMin,
      },
      transactionRequest: {
        from: ALICE,
        to: DIAMOND,
        data: "0x",
        value: "0",
        chainId: step.action.fromChainId,
        gasLimit: "200000",
      },
    }))
    mockPrepare.mockImplementation(async (_client, _native, tx) => tx)
    beforeBuild?.()
    return module.buildLeg({
      leg,
      input,
      slippage,
      exchange: null,
      context: context as never,
    })
  }

  it("re-quotes a later leg at what landed, without the Talisman fee", async () => {
    const landed = 2_800_000_000_000_000_000_000n

    const built = await buildSwapLeg(landed, [skyaiToTrump(landed.toString(), "15700000000000")])

    const [request] = mockLifiGetRoutes.mock.calls.at(-1) as [Record<string, unknown>]
    expect(request).toMatchObject({
      fromAddress: ALICE,
      toAddress: BOB,
      fromChainId: 56,
      toChainId: 56,
      fromAmount: landed.toString(),
      options: { integrator: "talisman", fee: 0, slippage: 0.005 },
    })
    expect(built.expectedOutput).toBe(15_700_000_000_000n)
    expect(built).not.toHaveProperty("acceptedOutput")
    expect(built.fees.map((fee) => fee.name)).toEqual(["Gas"])
    expect(built.txInfo).toMatchObject({
      type: "swap-lifi",
      protocolName: "fly",
      providerName: "Fly",
      fromAmount: landed.toString(),
      toAmount: "15700000000000",
    })
    expect(mockGetStepTransaction.mock.calls[0][0].action.fromAmount).toBe(landed.toString())
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.anything(),
      "56:evm-native",
      expect.objectContaining(prepared)
    )
  })

  describe("reports the quoted rate less the user's slippage, taken once, when the leg falls below it", () => {
    const quotedInput = 2_819_605_417_939_463_473_599n
    const landed = 2_800_000_000_000_000_000_000n
    const floors = [
      { at: "the quoted input", input: quotedInput, floor: 15_783_907_332_122n },
      { at: "a smaller landed input", input: landed, floor: 15_674_157_897_681n },
    ]

    it.each(floors)("reports nothing at the floor, at $at", async (case_) => {
      const fresh = skyaiToTrump(case_.input.toString(), case_.floor.toString())

      const built = await buildSwapLeg(case_.input, [fresh])

      expect(built.expectedOutput).toBe(case_.floor)
      expect(built).not.toHaveProperty("acceptedOutput")
    })

    it.each(floors)("builds a fresh minimum one planck below the floor, at $at", async (case_) => {
      const fresh = skyaiToTrump(case_.input.toString(), (case_.floor - 1n).toString())

      const built = await buildSwapLeg(case_.input, [fresh])

      expect(built.expectedOutput).toBe(case_.floor - 1n)
      expect(built.acceptedOutput).toBe(case_.floor)
    })

    it.each(floors)(
      "builds a prepared minimum one planck below the floor, at $at",
      async (case_) => {
        const fresh = skyaiToTrump(case_.input.toString(), case_.floor.toString())

        const built = await buildSwapLeg(case_.input, [fresh], {
          preparedToAmountMin: (case_.floor - 1n).toString(),
        })

        expect(built.expectedOutput).toBe(case_.floor - 1n)
        expect(built.acceptedOutput).toBe(case_.floor)
      }
    )
  })

  describe.each([
    {
      leg: "the first leg of a multi-step route",
      quotedRoute: usdtToTrump,
      recipient: ALICE,
      floor: 2_805_507_390_849_766_156_231n,
    },
    {
      leg: "a single-step swap",
      quotedRoute: usdtToTrumpInOneStep,
      recipient: BOB,
      floor: 15_783_907_332_122n,
    },
  ])("on $leg", ({ quotedRoute, recipient, floor }) => {
    const quoted = quotedRoute().steps[0]
    const firstStep = (toAmount: bigint, toAmountMin: bigint, slippage = 0.005) =>
      route(
        "fresh",
        [
          {
            ...quoted,
            action: { ...quoted.action, slippage },
            estimate: {
              ...quoted.estimate,
              toAmount: toAmount.toString(),
              toAmountMin: toAmountMin.toString(),
            },
          } as LiFiStep,
        ],
        ALICE,
        recipient
      )
    const lessSlippage = (toAmount: bigint, slippage: number) =>
      (toAmount * BigInt(Math.round((1 - slippage) * 10_000))) / 10_000n
    const routesTakingSlippageOff = (toAmount: bigint) =>
      mockLifiGetRoutes.mockImplementation(async (request: { options: { slippage: number } }) => ({
        routes: [
          firstStep(
            toAmount,
            lessSlippage(toAmount, request.options.slippage),
            request.options.slippage
          ),
        ],
        unavailableRoutes: { failed: [], filteredOut: [] },
      }))

    it("builds the leg as with no fresh route when LI.FI can't be reached to requote it", async () => {
      const outcome = (built: Promise<{ expectedOutput: bigint }>) =>
        built.then(
          ({ expectedOutput }) => expectedOutput,
          (error: Error) => error.message
        )
      const rateLimited = Object.assign(
        new Error("request failed", {
          cause: Object.assign(new Error("Too many requests"), { name: "HTTPError", status: 429 }),
        }),
        { name: "SDKError" }
      )

      const withNoRoute = await outcome(
        buildSwapLeg(100_000_000n, [], { quoted: quotedRoute(), legIndex: 0 })
      )
      const unreachable = await outcome(
        buildSwapLeg(100_000_000n, [], {
          quoted: quotedRoute(),
          legIndex: 0,
          beforeBuild: () => {
            mockLifiGetRoutes.mockReset()
            mockLifiGetRoutes.mockRejectedValue(rateLimited)
          },
        })
      )

      expect(unreachable).toEqual(withNoRoute)
    })

    it("holds the floor when the rate dipped, by asking LI.FI for less slippage", async () => {
      const dipped = (BigInt(quoted.estimate.toAmount) * 999n) / 1_000n

      const built = await buildSwapLeg(
        100_000_000n,
        [firstStep(dipped, lessSlippage(dipped, 0.005))],
        { quoted: quotedRoute(), legIndex: 0, beforeBuild: () => routesTakingSlippageOff(dipped) }
      )

      expect(built.expectedOutput).toBe(lessSlippage(dipped, 0.0039))
      expect(built.expectedOutput).toBeGreaterThanOrEqual(floor)
      expect(built).not.toHaveProperty("acceptedOutput")
      expect(mockGetStepTransaction.mock.lastCall?.[0].action.slippage).toBe(0.0039)
    })

    it("refuses a bridge whose fixed output fell below the floor, before funds move", async () => {
      await expect(
        buildSwapLeg(100_000_000n, [firstStep(floor - 1n, floor - 1n)], {
          quoted: quotedRoute(),
          legIndex: 0,
          beforeBuild: () => routesTakingSlippageOff(floor - 1n),
        })
      ).rejects.toThrow("moved too far")
    })
  })

  it("refuses a later leg LI.FI no longer routes", async () => {
    await expect(buildSwapLeg(2_800_000_000_000_000_000_000n, [])).rejects.toThrow("No route")
  })

  it("re-quotes a later leg into a native token on a page that never listed LI.FI's tokens", async () => {
    const landed = 2_819_605_417_939_463_473_599n
    const skyaiToBnb = (id: string, toAmountMin: string) =>
      step(id, {
        tool: "fly",
        name: "Fly",
        from: SKYAI,
        to: BNB,
        fromAmount: landed.toString(),
        toAmount: toAmountMin,
        toAmountMin,
        fromAddress: ALICE,
        toAddress: BOB,
        gas: { amount: "477658000000000", token: BNB },
        executionDuration: 0,
      })
    const usdtToBnb = route(
      "u2b",
      [usdtToTrump().steps[0], skyaiToBnb("u2b:1", "500000000000000000")],
      ALICE,
      BOB
    )
    vi.resetModules()
    const { lifiSwapModule: freshPage } = await import("../lifi-swap-module")

    const built = await buildSwapLeg(
      landed,
      [route("fresh", [skyaiToBnb("fresh:0", "500000000000000000")], ALICE, BOB)],
      {
        quoted: usdtToBnb,
        toTokenId: "56:evm-native",
        module: withSwapEnv(freshPage, uiSwapEnv),
      }
    )

    expect(built.expectedOutput).toBe(500_000_000_000_000_000n)
  })

  describe("when LI.FI cannot build a step its route list offered", () => {
    const landed = 2_800_000_000_000_000_000_000n
    const unbuildable = () =>
      new Error("[HTTPError] Step simulation failed: execution reverted", {
        cause: Object.assign(new Error("Step simulation failed: execution reverted"), {
          name: "HTTPError",
          status: 422,
        }),
      })
    const failingTool = (tool: string) => {
      const build = mockGetStepTransaction.getMockImplementation()
      mockGetStepTransaction.mockImplementation(async (step: LiFiStep) => {
        if (step.tool === tool) throw unbuildable()
        return build?.(step)
      })
    }
    const viaKyber = withStep(skyaiToTrump(landed.toString(), "15600000000000"), 0, (s) => ({
      ...s,
      tool: "kyberswap",
      toolDetails: { key: "kyberswap", name: "KyberSwap", logoURI: "" },
    }))
    const freshPage = async () => {
      vi.resetModules()
      return withSwapEnv((await import("../lifi-swap-module")).lifiSwapModule, uiSwapEnv)
    }

    const ethToArbParams: QuoteParams = {
      fromTokenId: BASE_ETH_ID,
      toTokenId: ARB_ID,
      fromAmount: 20_000_000_000_000_000n,
      fromAddress: ALICE,
      toAddress: BOB,
      input: "exact",
    }
    const routesAre = (...routes: Route[]) =>
      mockLifiGetRoutes.mockResolvedValue({
        routes,
        unavailableRoutes: { failed: [], filteredOut: [] },
      })
    const failFirstLeg = async (module: typeof lifiSwapModule) => {
      mockGetStepTransaction.mockRejectedValue(unbuildable())
      routesAre(ethToArb())
      const quote = [(await module.getQuote(ethToArbParams, signal)) ?? []].flat()[0]
      return module.buildLeg({
        leg: quote.legs[0],
        input: 20_000_000_000_000_000n,
        slippage: 0.005,
        exchange: null,
        context: context as never,
      })
    }

    it("sends the user back to the quotes before any funds move, and quotes the route no more", async () => {
      const module = await freshPage()

      await expect(failFirstLeg(module)).rejects.toMatchObject({
        name: "SwapRouteUnbuildableError",
      })
      expect(await module.getQuote(ethToArbParams, signal)).toBeNull()
    })

    it("keeps quoting the same bridge through other inner steps", async () => {
      const module = await freshPage()
      await expect(failFirstLeg(module)).rejects.toMatchObject({
        name: "SwapRouteUnbuildableError",
      })

      routesAre(
        withStep(ethToArb(), 0, (s) => ({
          ...s,
          includedSteps: [{ tool: "composer" }, { tool: s.tool }] as LiFiStep["includedSteps"],
        }))
      )
      expect(await module.getQuote(ethToArbParams, signal)).not.toBeNull()
    })

    it("builds a later leg through the next fresh route", async () => {
      const module = await freshPage()

      const built = await buildSwapLeg(
        landed,
        [skyaiToTrump(landed.toString(), "15700000000000"), viaKyber],
        { module, beforeBuild: () => failingTool("fly") }
      )

      expect(built.txInfo).toMatchObject({ protocolName: "kyberswap", providerName: "KyberSwap" })
      expect(built.expectedOutput).toBe(15_600_000_000_000n)
    })

    it("refuses a later leg when no fresh route builds", async () => {
      const module = await freshPage()

      await expect(
        buildSwapLeg(landed, [skyaiToTrump(landed.toString(), "15700000000000")], {
          module,
          beforeBuild: () => failingTool("fly"),
        })
      ).rejects.toThrow("No route")
    })
  })

  describe("when a fresh route spends through another contract than the one approved", () => {
    const landed = 2_800_000_000_000_000_000_000n
    const elsewhere = withStep(skyaiToTrump(landed.toString(), "15900000000000"), 0, (s) => ({
      ...s,
      estimate: { ...s.estimate, approvalAddress: BOB },
      action: s.action,
    }))

    it("builds the route that spends through the approved contract", async () => {
      const approved = skyaiToTrump(landed.toString(), "15700000000000")

      const built = await buildSwapLeg(landed, [elsewhere, approved])

      expect(built.expectedOutput).toBe(15_700_000_000_000n)
      expect(mockGetStepTransaction.mock.calls[0][0].estimate.approvalAddress).toBe(DIAMOND)
    })

    it("refuses the leg when no fresh route spends through it", async () => {
      await expect(buildSwapLeg(landed, [elsewhere])).rejects.toThrow("No route")
      expect(mockGetStepTransaction).not.toHaveBeenCalled()
    })

    it("keeps a single-step swap on the contract the user approved", async () => {
      const quoted = usdtToTrumpInOneStep()
      const elsewhere = withStep(quoted, 0, (s) => ({
        ...s,
        estimate: { ...s.estimate, approvalAddress: BOB },
        action: s.action,
      }))

      await buildSwapLeg(100_000_000n, [elsewhere], { quoted, legIndex: 0 })

      expect(mockGetStepTransaction.mock.calls[0][0].estimate.approvalAddress).toBe(DIAMOND)
    })
  })
})
