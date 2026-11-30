import {
  subGammaTokenId,
  subNativeTokenId,
  type Token,
  type TokenId,
} from "@talismn/chaindata-provider"
import { vi } from "vitest"
import { tryToDeleteOldTokenRatesDb } from "./TalismanTokenRatesDatabase"
import { fetchTokenRates, TokenRatesError } from "./TokenRates"

// Minimal token factory — only fields that fetchTokenRates touches
const makeToken = (overrides: Partial<Token> = {}): Token =>
  ({
    id: "token-1",
    type: "sub-native",
    coingeckoId: "polkadot",
    ...overrides,
  }) as Token

const makeLpToken = (): Token =>
  ({
    id: "lp-1",
    type: "evm-uniswapv2",
    platform: "ethereum",
    networkId: "1",
    coingeckoId0: "usd-coin",
    coingeckoId1: "wrapped-ethereum",
    tokenAddress0: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as `0x${string}`,
    tokenAddress1: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" as `0x${string}`,
  }) as unknown as Token

/** Build a mock fetch that resolves with the given JSON body. */
const mockFetchJson = (body: unknown) =>
  vi.fn().mockResolvedValue({ json: () => Promise.resolve(body) })

describe("TokenRatesError", () => {
  it("constructs with message and Response", () => {
    const res = new Response("body", { status: 500 })
    const err = new TokenRatesError("bad response", res)
    expect(err.message).toBe("bad response")
    expect(err.response).toBe(res)
  })
})

describe("fetchTokenRates", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const config = { apiUrl: "https://test-api.example.com" }

  it("returns a null rate for every token when no token has a coingeckoId", async () => {
    const mockFetch = mockFetchJson([])
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      "no-cg": makeToken({ id: "no-cg", coingeckoId: undefined }),
    }

    const result = await fetchTokenRates(tokens, ["usd"], config)
    expect(result).toEqual({ "no-cg": null })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("returns null rates for tokens without coingeckoId", async () => {
    // API returns rates for the token that has a coingeckoId
    const apiResponse = [[[10, 100, 0.01]]]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      "has-cg": makeToken({ id: "has-cg", coingeckoId: "polkadot" }),
      "no-cg": makeToken({ id: "no-cg", coingeckoId: undefined }),
    }

    const result = await fetchTokenRates(tokens, ["usd"], config)
    expect(result["has-cg"]).toBeDefined()
    expect(result["no-cg"]).toBeNull()
  })

  it("multiple tokens sharing the same coingeckoId get the same rates", async () => {
    // Two tokens share "polkadot" coingeckoId — only one API entry
    const apiResponse = [[[5, 500, 0.02]]]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      "dot-a": makeToken({ id: "dot-a", coingeckoId: "polkadot" }),
      "dot-b": makeToken({ id: "dot-b", coingeckoId: "polkadot" }),
    }

    const result = await fetchTokenRates(tokens, ["usd"], config)
    expect(result["dot-a"]).toEqual(result["dot-b"])
    expect(result["dot-a"]).toEqual({
      usd: { price: 5, marketCap: 500, change24h: 0.02 },
    })
  })

  it("uses correct API URL from config", async () => {
    const apiResponse = [[[1, 2, 3]]]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      t: makeToken({ id: "t", coingeckoId: "polkadot" }),
    }

    await fetchTokenRates(tokens, ["usd"], config)

    expect(mockFetch).toHaveBeenCalledWith(
      "https://test-api.example.com/token-rates",
      expect.objectContaining({ method: "POST" })
    )
  })

  it("sends POST with correct body (coingeckoIds sorted + currencyIds)", async () => {
    const apiResponse = [[[1, 2, 3]], [[4, 5, 6]]]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      t1: makeToken({ id: "t1", coingeckoId: "zzz-coin" }),
      t2: makeToken({ id: "t2", coingeckoId: "aaa-coin" }),
    }

    await fetchTokenRates(tokens, ["usd"], config)

    const call = mockFetch.mock.calls[0]
    const body = JSON.parse(call[1].body)
    // coingeckoIds should be sorted alphabetically
    expect(body.coingeckoIds).toEqual(["aaa-coin", "zzz-coin"])
    expect(body.currencyIds).toEqual(["usd"])
  })

  it("handles multiple currencies", async () => {
    // polkadot rates for usd and eur
    const apiResponse = [
      [
        [7.5, 9e9, 0.03],
        [6.8, 8e9, 0.02],
      ],
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      dot: makeToken({ id: "dot", coingeckoId: "polkadot" }),
    }

    const result = await fetchTokenRates(tokens, ["usd", "eur"], config)
    expect(result.dot).toEqual({
      usd: { price: 7.5, marketCap: 9e9, change24h: 0.03 },
      eur: { price: 6.8, marketCap: 8e9, change24h: 0.02 },
    })
  })
})

describe("fetchTokenRates — TAO currency", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const config = { apiUrl: "https://test-api.example.com" }

  it("injects bittensor coingeckoId and usd currencyId when tao in currencyIds", async () => {
    // We ask for just ["tao"] on a polkadot token.
    // effectiveCoingeckoIds = [...Set(["polkadot"]).add("bittensor")] = ["polkadot", "bittensor"]
    // effectiveCurrencyIds: ["usd"] (tao removed, usd added)
    const apiResponse = [
      [[7.5, 9e9, 0.03]], // polkadot usd (index 0)
      [[50_000, 1e10, 0.05]], // bittensor usd (index 1)
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      dot: makeToken({ id: "dot", coingeckoId: "polkadot" }),
    }

    await fetchTokenRates(tokens, ["tao"], config)

    const body = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(body.coingeckoIds).toContain("bittensor")
    expect(body.currencyIds).toContain("usd")
    expect(body.currencyIds).not.toContain("tao")
  })

  it("calculates TOKEN→TAO rate as tokenUsdRate / taoUsdRate", async () => {
    // effectiveCoingeckoIds = ["polkadot", "bittensor"], effectiveCurrencyIds = ["usd"]
    const taoUsd = 400
    const dotUsd = 8
    const apiResponse = [
      [[dotUsd, 9e9, 0.03]], // polkadot usd (index 0)
      [[taoUsd, 1e10, 0.05]], // bittensor usd (index 1)
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      dot: makeToken({ id: "dot", coingeckoId: "polkadot" }),
    }

    const result = await fetchTokenRates(tokens, ["tao"], config)
    expect(result.dot?.tao?.price).toBeCloseTo(dotUsd / taoUsd)
  })

  it("hardcodes TAO→TAO to [1, null, null]", async () => {
    // bittensor token requesting tao currency
    // coingeckoIds sorted: ["bittensor"], effectiveCurrencyIds: ["usd"]
    const apiResponse = [[[400, 1e10, 0.05]]]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      tao: makeToken({ id: "tao", coingeckoId: "bittensor" }),
    }

    const result = await fetchTokenRates(tokens, ["tao"], config)
    expect(result.tao?.tao).toEqual({ price: 1, marketCap: null, change24h: null })
  })

  it("calculates the TAO 24h change from the USD changes, in percent", async () => {
    // the coins api returns 24h changes in percent: TAO +1.31%, DOT -0.95%
    const taoChange = 1.31
    const dotChange = -0.95
    // effectiveCoingeckoIds = ["polkadot", "bittensor"]
    const apiResponse = [
      [[8, 9e9, dotChange]], // polkadot usd (index 0)
      [[400, 1e10, taoChange]], // bittensor usd (index 1)
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      dot: makeToken({ id: "dot", coingeckoId: "polkadot" }),
    }

    const result = await fetchTokenRates(tokens, ["tao"], config)
    // (1 - 0.0095) / (1 + 0.0131) - 1 = -2.23%
    expect(result.dot?.tao?.change24h).toBeCloseTo(-2.231, 3)
  })

  it("returns null TOKEN→TAO rate when taoUsdRate is 0 (division by zero)", async () => {
    // effectiveCoingeckoIds = ["polkadot", "bittensor"]
    const apiResponse = [
      [[8, 9e9, 0.03]], // polkadot usd (index 0)
      [[0, 0, 0]], // bittensor usd = 0 (index 1)
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      dot: makeToken({ id: "dot", coingeckoId: "polkadot" }),
    }

    const result = await fetchTokenRates(tokens, ["tao"], config)
    expect(result.dot?.tao?.price).toBeNull()
  })

  it("includes both tao and regular currencies together", async () => {
    // Request ["usd", "tao"]. effectiveCurrencyIds: ["usd"] (tao removed, usd present)
    // effectiveCoingeckoIds = ["polkadot", "bittensor"]
    const taoUsd = 400
    const dotUsd = 8
    const apiResponse = [
      [[dotUsd, 9e9, 0.03]], // polkadot → usd (index 0)
      [[taoUsd, 1e10, 0.05]], // bittensor → usd (index 1)
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      dot: makeToken({ id: "dot", coingeckoId: "polkadot" }),
    }

    const result = await fetchTokenRates(tokens, ["usd", "tao"], config)
    // Should have both usd and tao rates
    expect(result.dot?.usd?.price).toBe(dotUsd)
    expect(result.dot?.tao?.price).toBeCloseTo(dotUsd / taoUsd)
  })
})

describe("fetchTokenRates — gamma credits", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const config = { apiUrl: "https://test-api.example.com" }
  const TAO_ID = subNativeTokenId("bittensor")
  const GAMMA_ID = subGammaTokenId("bittensor", 25)
  const tao = makeToken({ id: TAO_ID, networkId: "bittensor", coingeckoId: "bittensor" })
  const gamma = makeToken({
    id: GAMMA_ID,
    type: "substrate-gamma",
    networkId: "bittensor",
    coingeckoId: undefined,
  })
  const dot = makeToken({ id: "dot", coingeckoId: "polkadot" })

  it("prices one gamma at 1 USD, converted with the TAO cross rate", async () => {
    // coingeckoIds sorted: ["bittensor", "polkadot"], currencies ["usd", "aud"]
    const mockFetch = mockFetchJson([
      [
        [300, 1e10, 2],
        [450, 1.5e10, 2],
      ],
      [
        [8, 9e9, 1],
        [12, 1.4e10, 1],
      ],
    ])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates(
      { [TAO_ID]: tao, [GAMMA_ID]: gamma, dot },
      ["usd", "aud"],
      config
    )

    expect(result[GAMMA_ID]).toEqual({ usd: { price: 1 }, aud: { price: 1.5 } })
    expect(result[GAMMA_ID]?.usd?.price).toBe(1)
  })

  it("prices gamma in tao at 1 / TAO's USD price", async () => {
    const mockFetch = mockFetchJson([[[300, 1e10, 2]]])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates({ [TAO_ID]: tao, [GAMMA_ID]: gamma }, ["tao"], config)

    expect(JSON.parse(mockFetch.mock.calls[0][1].body).currencyIds).toEqual(["usd"])
    expect(result[GAMMA_ID]).toEqual({ tao: { price: 1 / 300 } })
    expect(result[TAO_ID]).toEqual({ tao: { price: 1, marketCap: null, change24h: null } })
  })

  it("fetches usd for gamma when it was not requested, and returns only the requested currencies", async () => {
    // currencies sent: ["aud", "usd"]
    const mockFetch = mockFetchJson([
      [
        [450, 1.5e10, 2],
        [300, 1e10, 2],
      ],
    ])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates({ [TAO_ID]: tao, [GAMMA_ID]: gamma }, ["aud"], config)

    expect(JSON.parse(mockFetch.mock.calls[0][1].body).currencyIds).toEqual(["aud", "usd"])
    expect(result).toEqual({
      [TAO_ID]: { aud: { price: 450, marketCap: 1.5e10, change24h: 2 } },
      [GAMMA_ID]: { aud: { price: 1.5 } },
    })
  })

  it("never sends a gamma token's own coingeckoId", async () => {
    const mockFetch = mockFetchJson([[[300, 1e10, 2]]])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates(
      { [TAO_ID]: tao, [GAMMA_ID]: { ...gamma, coingeckoId: "fake-gamma" } },
      ["usd"],
      config
    )

    expect(JSON.parse(mockFetch.mock.calls[0][1].body).coingeckoIds).toEqual(["bittensor"])
    expect(result[GAMMA_ID]).toEqual({ usd: { price: 1 } })
  })

  it("is null when TAO has no USD price", async () => {
    const mockFetch = mockFetchJson([[null, [450, 1.5e10, 2]]])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates(
      { [TAO_ID]: tao, [GAMMA_ID]: gamma },
      ["usd", "aud"],
      config
    )

    expect(result[GAMMA_ID]).toBeNull()
  })

  it("is null when TAO's USD price is 0", async () => {
    const mockFetch = mockFetchJson([
      [
        [0, 0, 0],
        [450, 1.5e10, 2],
      ],
    ])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates(
      { [TAO_ID]: tao, [GAMMA_ID]: gamma },
      ["usd", "aud"],
      config
    )

    expect(result[GAMMA_ID]).toBeNull()
  })

  it("is null when the native token is not in the token list", async () => {
    const mockFetch = mockFetchJson([[[8, 9e9, 1]]])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates({ [GAMMA_ID]: gamma, dot }, ["usd"], config)

    expect(result).toEqual({
      [GAMMA_ID]: null,
      dot: { usd: { price: 8, marketCap: 9e9, change24h: 1 } },
    })
  })

  it("is null without a request when the list holds only gamma", async () => {
    const mockFetch = mockFetchJson([])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates({ [GAMMA_ID]: gamma }, ["usd"], config)

    expect(result).toEqual({ [GAMMA_ID]: null })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("is null when the native token has no coingeckoId (testnet)", async () => {
    const testnetTaoId = subNativeTokenId("bittensor-testnet")
    const testnetGammaId = subGammaTokenId("bittensor-testnet", 25)
    const mockFetch = mockFetchJson([[[8, 9e9, 1]]])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates(
      {
        [testnetTaoId]: makeToken({
          id: testnetTaoId,
          networkId: "bittensor-testnet",
          coingeckoId: undefined,
        }),
        [testnetGammaId]: { ...gamma, id: testnetGammaId, networkId: "bittensor-testnet" },
        dot,
      },
      ["usd"],
      config
    )

    expect(result[testnetTaoId]).toBeNull()
    expect(result[testnetGammaId]).toBeNull()
  })

  it("is null in a currency that TAO has no rate in", async () => {
    // currencies sent: ["usd", "aud", "btc"]
    const mockFetch = mockFetchJson([[[300, 1e10, 2], null, [0.003, 1e10, 1]]])
    vi.stubGlobal("fetch", mockFetch)

    const result = await fetchTokenRates(
      { [TAO_ID]: tao, [GAMMA_ID]: gamma },
      ["usd", "aud", "btc"],
      config
    )

    expect(result[GAMMA_ID]).toEqual({ usd: { price: 1 }, aud: null, btc: { price: 0.00001 } })
  })
})

describe("fetchTokenRates — LP tokens", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const config = { apiUrl: "https://test-api.example.com" }

  it("evm-uniswapv2 tokens on ethereum extract underlying coingeckoIds", async () => {
    // LP token has coingeckoId0=usd-coin and coingeckoId1=wrapped-ethereum
    // sorted: ["usd-coin", "wrapped-ethereum"]
    const apiResponse = [
      [[1, 1e9, 0.001]], // usd-coin
      [[3500, 4e11, 0.02]], // wrapped-ethereum
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const tokens: Record<TokenId, Token> = {
      "lp-1": makeLpToken(),
    }

    await fetchTokenRates(tokens, ["usd"], config)

    const body = JSON.parse(mockFetch.mock.calls[0][1].body)
    expect(body.coingeckoIds).toContain("usd-coin")
    expect(body.coingeckoIds).toContain("wrapped-ethereum")
  })

  it("non-ethereum LP tokens are skipped", async () => {
    const mockFetch = mockFetchJson([])
    vi.stubGlobal("fetch", mockFetch)

    const lpOnPolygon = {
      ...makeLpToken(),
      id: "lp-polygon",
      platform: "polygon",
    } as unknown as Token

    const tokens: Record<TokenId, Token> = {
      "lp-polygon": lpOnPolygon,
    }

    const result = await fetchTokenRates(tokens, ["usd"], config)
    expect(result).toEqual({ "lp-polygon": null })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("LP token without its own coingeckoId gets null in result", async () => {
    const apiResponse = [
      [[1, 1e9, 0.001]], // usd-coin
      [[3500, 4e11, 0.02]], // wrapped-ethereum
    ]
    const mockFetch = mockFetchJson(apiResponse)
    vi.stubGlobal("fetch", mockFetch)

    const lpToken = makeLpToken()
    const tokens: Record<TokenId, Token> = {
      "lp-1": lpToken,
    }

    const result = await fetchTokenRates(tokens, ["usd"], config)
    // LP token itself has no coingeckoId, so its entry is null
    expect(result["lp-1"]).toBeNull()
  })
})

describe("tryToDeleteOldTokenRatesDb", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("calls indexedDB.deleteDatabase with correct name", () => {
    const deleteDb = vi.fn()
    vi.stubGlobal("indexedDB", { deleteDatabase: deleteDb })

    tryToDeleteOldTokenRatesDb()

    expect(deleteDb).toHaveBeenCalledWith("TalismanTokenRates")
  })

  it("does not throw when indexedDB.deleteDatabase throws", () => {
    vi.stubGlobal("indexedDB", {
      deleteDatabase: () => {
        throw new Error("not available")
      },
    })

    expect(() => tryToDeleteOldTokenRatesDb()).not.toThrow()
  })
})
