import BigNumber from "bignumber.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BaseQuote } from "../common.swap-module"

const { mockFetch, swapsConfig } = vi.hoisted(() => ({
  mockFetch:
    vi.fn<(url: string, init?: RequestInit) => Promise<{ json: () => Promise<unknown> }>>(),
  swapsConfig: {
    simpleswapDiscountedCurrencies: [] as string[],
    simpleswap: {
      networks: { eth: "1" },
      tokens: { eth: "1:evm-native", dot: "polkadot:substrate-native" },
    },
  },
}))

vi.mock("@core/domains/app/store.remoteConfig", () => ({
  remoteConfigStore: { get: vi.fn(async () => swapsConfig) },
}))

// the token uiSwapEnv's proxyFetch sends to the SimpleSwap proxy
vi.mock("@ui/api", () => ({ api: { gandalfAccessToken: async () => "jwt-ui" } }))

const EVM_NETWORK = { id: "1", platform: "ethereum", nativeTokenId: "1:evm-native" }
const ETH = { id: "1:evm-native", type: "evm-native", decimals: 18, symbol: "ETH", networkId: "1" }
const DOT = {
  id: "polkadot:substrate-native",
  type: "substrate-native",
  decimals: 10,
  symbol: "DOT",
  networkId: "polkadot",
}

vi.mock("@ui/state/chaindata", async () => {
  const { of } = await import("rxjs")
  return {
    getNetworks$: vi.fn(() => of([])),
    getNetworkById$: vi.fn(() => of(EVM_NETWORK)),
    getNetworksMapById$: vi.fn(() => of({ "1": EVM_NETWORK })),
    getToken$: vi.fn(() => of(ETH)),
    getTokensMap$: vi.fn(() => of({ [ETH.id]: ETH, [DOT.id]: DOT })),
  }
})

vi.mock("@ui/state/accounts", async () => {
  const { of } = await import("rxjs")
  return { accounts$: of([]) }
})

vi.mock("@ui/state/balances", () => ({ getBalances$: vi.fn() }))

vi.mock("@ui/domains/Ethereum/usePublicClient", () => ({
  getExtensionPublicClient: vi.fn(() => ({
    getGasPrice: async () => 10_000_000_000n,
    estimateGas: async () => 21_000n,
  })),
}))

vi.mock("../evm-gas-check", () => ({
  prepareTransactionRequestWithGasCheck: vi.fn(
    async (_client: unknown, _feeTokenId: string, request: unknown) => request
  ),
}))

vi.stubGlobal("fetch", mockFetch)

const { simpleswapSwapModule: simpleswapPageModule } = await import("../simpleswap-swap-module")
const { uiSwapEnv, withSwapEnv } = await import("../../swapEnv.ui")
const simpleswapSwapModule = withSwapEnv(simpleswapPageModule, uiSwapEnv)
const { confirmSwap } = await import("./confirmSwap")
const { getExtensionPublicClient } = await import("@ui/domains/Ethereum/usePublicClient")

const FROM_ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
const TO_ADDRESS = "5GW7UHZ9tLocJUaMXFWkr48QHgVoq5tVR1az62mknFacM3cu"
const DEPOSIT_ADDRESS = "0x70045A9F59A354550EC0272f73AAe03B01Fb8a7a"
const ONE_ETH = 10n ** 18n

const currency = (symbol: string, network: string) => ({
  name: symbol,
  symbol,
  network,
  precision: null,
  contract_address: null,
  extra_id: "",
  has_extra_id: false,
  address_explorer: "",
  confirmations_from: "",
  image: "",
  isFiat: false,
})

const EXCHANGE = {
  id: "exchange-1",
  currency_from: "eth",
  currency_to: "dot",
  expected_amount: "0.99",
  address_from: DEPOSIT_ADDRESS,
  address_to: TO_ADDRESS,
}

const respond = (url: string) => {
  const { pathname } = new URL(url)
  switch (pathname) {
    case "/get_all_currencies":
      return [currency("eth", "eth"), currency("dot", "dot")]
    case "/get_pairs":
      return ["dot"]
    case "/get_ranges":
      return { min: "0.01" }
    case "/get_estimated":
      return "250.5"
    case "/create_exchange":
      return EXCHANGE
    default:
      throw new Error(`unexpected request ${pathname}`)
  }
}

// every request of this file; quoteEthToDot clears mockFetch's calls, and the currency list is
// fetched once per file
const sentRequests: { url: URL; init?: RequestInit }[] = []

beforeEach(() => {
  mockFetch.mockReset()
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    sentRequests.push({ url: new URL(url), init })
    return { json: async () => respond(url) }
  })
})

const quoteEthToDot = async (toAddress = TO_ADDRESS) => {
  const signal = new AbortController().signal
  await simpleswapSwapModule.getFromAssets(signal)
  const quote = await simpleswapSwapModule.getQuote(
    {
      fromTokenId: ETH.id,
      toTokenId: DOT.id,
      fromAmount: ONE_ETH,
      fromAddress: FROM_ADDRESS,
      toAddress,
      input: "exact",
    },
    signal
  )
  if (!quote || Array.isArray(quote)) throw new Error("expected a single quote")
  mockFetch.mockClear()
  return quote
}

const createExchangeRequests = () =>
  mockFetch.mock.calls.filter(([url]) => new URL(url).pathname === "/create_exchange")

const confirmEthToDot = (quote: BaseQuote) =>
  confirmSwap({
    module: simpleswapSwapModule,
    quote,
    fromTokenId: ETH.id,
    toTokenId: DOT.id,
    fromAddress: FROM_ADDRESS,
    toAddress: TO_ADDRESS,
    fromAmount: ONE_ETH,
    context: { platform: "ethereum" },
  })

describe("simpleswapSwapModule quote", () => {
  it("keeps the quote, without a gas fee, when the deposit gas estimate fails", async () => {
    vi.mocked(getExtensionPublicClient).mockReturnValueOnce({
      getGasPrice: async () => 10_000_000_000n,
      estimateGas: async () => {
        throw new Error("execution reverted")
      },
    } as unknown as ReturnType<typeof getExtensionPublicClient>)

    const quote = await quoteEthToDot()

    expect(quote.fees.map((fee) => fee.name)).toEqual(["Talisman Fee"])
  })
})

describe("simpleswapSwapModule confirm screen", () => {
  it("creates one exchange and deposits its expected amount", async () => {
    expect(await confirmEthToDot(await quoteEthToDot())).toEqual({
      transaction: {
        platform: "ethereum",
        transaction: {
          chain: null,
          to: DEPOSIT_ADDRESS,
          value: 990_000_000_000_000_000n,
          account: FROM_ADDRESS,
        },
      },
      fees: [
        { name: "Est. Gas Fees", gas: true, tokenId: ETH.id, amount: BigNumber("0.00021") },
        { name: "Talisman Fee", tokenId: ETH.id, amount: BigNumber("0.015") },
      ],
      txInfo: {
        type: "swap-simpleswap",
        exchangeId: "exchange-1",
        fromTokenId: ETH.id,
        toTokenId: DOT.id,
        fromAmount: "1000000000000000000",
        toAmount: "2505000000000",
        to: TO_ADDRESS,
      },
    })
    expect(createExchangeRequests()).toHaveLength(1)
  })

  it("creates no exchange for a quote built for another recipient", async () => {
    const quote = await quoteEthToDot("5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty")

    await expect(confirmEthToDot(quote)).rejects.toThrow("Please select the quote again")
    expect(createExchangeRequests()).toHaveLength(0)
  })
})

describe("simpleswapSwapModule requests", () => {
  it("go to Talisman's SimpleSwap proxy with the Gandalf token and no API key", async () => {
    const signal = new AbortController().signal
    expect(await simpleswapSwapModule.getToAssets(ETH.id, signal)).toEqual([ETH.id, DOT.id])
    await confirmEthToDot(await quoteEthToDot())

    expect(new Set(sentRequests.map(({ url }) => url.pathname))).toEqual(
      new Set([
        "/get_all_currencies",
        "/get_pairs",
        "/get_ranges",
        "/get_estimated",
        "/create_exchange",
      ])
    )
    for (const { url, init } of sentRequests) {
      expect(url.origin).toBe("https://simpleswap.talisman.xyz")
      expect(url.searchParams.has("api_key")).toBe(false)
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer jwt-ui")
    }
  })

  it("posts the exchange parameters as a JSON body with no query", async () => {
    await confirmEthToDot(await quoteEthToDot())

    const [[url, init]] = createExchangeRequests()
    expect(new URL(url).search).toBe("")
    expect(init?.method).toBe("POST")
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json")
    expect(JSON.parse(String(init?.body))).toEqual({
      fixed: false,
      address_to: TO_ADDRESS,
      amount: 1,
      currency_from: "eth",
      currency_to: "dot",
      extra_id_to: "",
      user_refund_address: null,
      user_refund_extra_id: null,
    })
  })
})

describe("simpleswapSwapModule Talisman fee", () => {
  afterEach(() => {
    swapsConfig.simpleswapDiscountedCurrencies = []
  })

  it("is the standard fee on a route without a discounted currency", async () => {
    const quote = await quoteEthToDot()
    expect(quote.talismanFee).toBe(0.015)
    expect(quote.fees).toContainEqual({
      name: "Talisman Fee",
      tokenId: ETH.id,
      amount: BigNumber("0.015"),
    })
  })

  it("is the discounted fee when either currency is discounted", async () => {
    swapsConfig.simpleswapDiscountedCurrencies = ["dot"]
    const quote = await quoteEthToDot()
    expect(quote.talismanFee).toBe(0.004)
    expect(quote.fees).toContainEqual({
      name: "Talisman Fee",
      tokenId: ETH.id,
      amount: BigNumber("0.004"),
    })
  })
})
