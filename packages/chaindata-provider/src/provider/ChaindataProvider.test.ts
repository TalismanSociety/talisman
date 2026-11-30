import { filter, firstValueFrom, type Observable, ReplaySubject, Subject, timeout } from "rxjs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  makeChaindata,
  makeDotNetwork,
  makeEthNetwork,
  makeEvmNativeToken,
  makeInvalidToken,
  makeLegacyPersistedData,
  makeSubDTaoToken,
  makeUnknownTokenTypeData,
} from "../__fixtures__/chaindata"
import { type SubGammaToken, subDTaoTokenId, type Token } from "../chaindata"
import log from "../log"
import { parseChaindataFileChunked } from "../state/chunkedValidation"
import type { Chaindata, CustomChaindata } from "../state/schema"
import { ChaindataProvider, type ChaindataStorage } from "./ChaindataProvider"

// ── Mocks ────────────────────────────────────────────────────────────

let githubSubject: Subject<Chaindata>

vi.mock("../state/remoteChaindata", () => ({
  getRemoteChaindata$: () => githubSubject,
}))

vi.mock("../state/oldDb", () => ({
  tryToDeleteOldChaindataDb: vi.fn(),
}))

vi.mock("../state/initChaindata.json", () => ({
  default: {
    networks: [],
    tokens: [],
    miniMetadatas: [],
  },
}))

// ── Helpers ──────────────────────────────────────────────────────────

const EMPTY_STORAGE: ChaindataStorage = {
  networks: [],
  tokens: [],
  miniMetadatas: [],
}

/** Wait for the first value that matches, however long the chunked pipeline takes */
const until = <T>(source$: Observable<T>, predicate: (value: T) => boolean) =>
  firstValueFrom(source$.pipe(filter(predicate), timeout(3_000)))

const GAMMA_25_ID = "bittensor:substrate-gamma:25"

const makeSubGammaToken = (overrides: Partial<SubGammaToken> = {}): SubGammaToken => ({
  id: GAMMA_25_ID,
  networkId: "bittensor",
  type: "substrate-gamma",
  platform: "polkadot",
  decimals: 9,
  symbol: "GAMMA",
  netuid: 25,
  isTransferable: false,
  ...overrides,
})

// ── Tests ────────────────────────────────────────────────────────────

beforeEach(() => {
  githubSubject = new Subject<Chaindata>()
})

describe("ChaindataProvider", () => {
  // ── Constructor + storage initialization ────────────────────────

  describe("constructor + storage initialization", () => {
    it("starts with empty default storage when no args provided", async () => {
      const provider = new ChaindataProvider()
      const storage = await firstValueFrom(provider.storage$)
      expect(storage).toEqual(EMPTY_STORAGE)
    })

    it("accepts persistedStorage as a valid object", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })
      const storage = await firstValueFrom(provider.storage$)
      expect(storage.networks).toEqual(data.networks)
      expect(storage.tokens).toEqual(data.tokens)
      expect(storage.miniMetadatas).toEqual(data.miniMetadatas)
    })

    it("accepts persistedStorage as a Promise resolving to valid data", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({
        persistedStorage: Promise.resolve(data),
      })
      const storage = await firstValueFrom(provider.storage$)
      expect(storage.networks).toEqual(data.networks)
      expect(storage.tokens).toEqual(data.tokens)
    })

    it("starts with DEFAULT_STORAGE when Promise resolves to undefined", async () => {
      const provider = new ChaindataProvider({
        persistedStorage: Promise.resolve(undefined),
      })
      const storage = await firstValueFrom(provider.storage$)
      expect(storage).toEqual(EMPTY_STORAGE)
    })
  })

  // ── Custom chaindata ────────────────────────────────────────────

  describe("custom chaindata", () => {
    it("merges custom chaindata from an observable", async () => {
      const customToken = makeEvmNativeToken({
        id: "137-evm-native",
        networkId: "137",
        symbol: "MATIC",
      })
      const customNetwork = makeEthNetwork({
        id: "137",
        name: "Polygon",
        nativeTokenId: "137-evm-native",
      })
      const custom$ = new ReplaySubject<CustomChaindata>(1)
      custom$.next({ tokens: [customToken], networks: [customNetwork] })
      const provider = new ChaindataProvider({ customChaindata$: custom$ })

      const tokens = await firstValueFrom(provider.tokens$)
      expect(tokens.some((t) => t.id === "137-evm-native")).toBe(true)

      const networks = await firstValueFrom(provider.networks$)
      expect(networks.some((n) => n.id === "137")).toBe(true)
    })

    it("merges custom chaindata from a plain object", async () => {
      const customToken = makeEvmNativeToken({
        id: "10-evm-native",
        networkId: "10",
        symbol: "ETH",
      })
      const customNetwork = makeEthNetwork({
        id: "10",
        name: "Optimism",
        nativeTokenId: "10-evm-native",
      })
      const provider = new ChaindataProvider({
        customChaindata$: { tokens: [customToken], networks: [customNetwork] },
      })

      const tokens = await firstValueFrom(provider.tokens$)
      expect(tokens.some((t) => t.id === "10-evm-native")).toBe(true)
    })
  })

  // ── Dynamic tokens ──────────────────────────────────────────────

  describe("registerDynamicTokens", () => {
    it("registers valid tokens that appear in combined output", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const newToken = makeEvmNativeToken({
        id: "42161-evm-native",
        networkId: "42161",
        symbol: "ETH",
      })
      await provider.registerDynamicTokens([newToken])

      const tokens = await firstValueFrom(provider.tokens$)
      expect(tokens.some((t) => t.id === "42161-evm-native")).toBe(true)
    })

    it("throws when registering an invalid token (TokenSchema.parse fails)", async () => {
      const provider = new ChaindataProvider()
      const invalid = makeInvalidToken() as unknown as Token
      await expect(provider.registerDynamicTokens([invalid])).rejects.toThrow()
    })

    it("does not drop tokens when registrations from concurrent module pipelines interleave", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const token1 = makeEvmNativeToken({
        id: "42161-evm-native",
        networkId: "42161",
        symbol: "ETH",
      })
      const token2 = makeEvmNativeToken({
        id: "10-evm-native",
        networkId: "10",
        symbol: "ETH",
      })

      // no await between the calls: both read-merge-write cycles are in flight together
      // (this is how balance module pipelines call it — fire-and-forget from a tap)
      await Promise.all([
        provider.registerDynamicTokens([token1]),
        provider.registerDynamicTokens([token2]),
      ])

      const tokens = await firstValueFrom(provider.tokens$)
      expect(tokens.some((t) => t.id === "42161-evm-native")).toBe(true)
      expect(tokens.some((t) => t.id === "10-evm-native")).toBe(true)
    })

    it("does not let a solana token shadow its curated entry", async () => {
      const mintAddress = "So11111111111111111111111111111111111111112"
      const id = `solana-sol-token2022-${mintAddress}`
      const token = {
        id,
        networkId: "solana",
        type: "sol-token2022",
        platform: "solana",
        decimals: 9,
        mintAddress,
      }
      const curatedToken = { ...token, symbol: "CUR", logo: "https://example.com/cur.svg" } as Token
      const onChainToken = { ...token, symbol: "CHAIN", isDefault: true } as Token
      const dynamicTokens$ = new ReplaySubject<Token[]>(1)
      dynamicTokens$.next([])
      const provider = new ChaindataProvider({
        persistedStorage: makeChaindata({ tokens: [...makeChaindata().tokens, curatedToken] }),
        dynamicTokens$,
      })

      await provider.registerDynamicTokens([onChainToken])

      expect(await firstValueFrom(dynamicTokens$)).toEqual([])
      const combined = await firstValueFrom(provider.getTokenById$(id))
      expect(combined?.symbol).toBe("CUR")
      expect(combined?.logo).toBe("https://example.com/cur.svg")
    })

    it("does not let a gamma token shadow its curated entry", async () => {
      const curatedToken = makeSubGammaToken({
        name: "Gamma 25 (curated)",
        logo: "https://example.com/gamma-25.svg",
      })
      const dynamicTokens$ = new ReplaySubject<Token[]>(1)
      dynamicTokens$.next([])
      const provider = new ChaindataProvider({
        persistedStorage: makeChaindata({ tokens: [...makeChaindata().tokens, curatedToken] }),
        dynamicTokens$,
      })

      await provider.registerDynamicTokens([makeSubGammaToken({ name: "Gamma 25 (runtime)" })])

      expect(await firstValueFrom(dynamicTokens$)).toEqual([])
      const combined = await firstValueFrom(provider.getTokenById$(GAMMA_25_ID))
      expect(combined?.name).toBe("Gamma 25 (curated)")
      expect(combined?.logo).toBe("https://example.com/gamma-25.svg")
    })
  })

  describe("syncDynamicTokens", () => {
    const SOL_SPL_DYNAMIC_ID = "solana-sol-spl-So11111111111111111111111111111111111111112"

    const makeSolSplDynamicToken = (overrides: Partial<Token> = {}): Token =>
      ({
        id: SOL_SPL_DYNAMIC_ID,
        networkId: "solana",
        type: "sol-spl",
        platform: "solana",
        decimals: 9,
        symbol: "DYN",
        mintAddress: "So11111111111111111111111111111111111111112",
        ...overrides,
      }) as Token

    it("removes a sol-spl dynamic token once it is curated into default chaindata", async () => {
      const dynamicToken = makeSolSplDynamicToken({ symbol: "DYN", name: "Dynamic" })
      // default chaindata gets a curated entry with the same id (different symbol/name)
      const curatedToken = makeSolSplDynamicToken({ symbol: "WSOL", name: "Wrapped SOL" })
      const data = makeChaindata({
        tokens: [...makeChaindata().tokens, curatedToken],
      })
      const provider = new ChaindataProvider({ persistedStorage: data })
      await provider.registerDynamicTokens([dynamicToken])

      await provider.syncDynamicTokens()

      // combined chaindata should now show the curated metadata, not the dynamic one
      const token = await firstValueFrom(provider.getTokenById$(SOL_SPL_DYNAMIC_ID))
      expect(token).not.toBeNull()
      expect(token!.symbol).toBe("WSOL")
      expect((token as { name?: string }).name).toBe("Wrapped SOL")
    })

    it("keeps a sol-spl dynamic token when no curated entry exists", async () => {
      const dynamicToken = makeSolSplDynamicToken({ symbol: "DYN" })
      const provider = new ChaindataProvider({ persistedStorage: makeChaindata() })
      await provider.registerDynamicTokens([dynamicToken])

      await provider.syncDynamicTokens()

      const token = await firstValueFrom(provider.getTokenById$(SOL_SPL_DYNAMIC_ID))
      expect(token).not.toBeNull()
      expect(token!.symbol).toBe("DYN")
    })

    it("doesn't read the dtao token map when there are no dtao positions", async () => {
      const provider = new ChaindataProvider({ persistedStorage: makeChaindata() })
      await provider.registerDynamicTokens([makeSolSplDynamicToken()])
      const getTokensMapById = vi.spyOn(provider, "getTokensMapById")

      await provider.syncDynamicTokens()

      expect(getTokensMapById).not.toHaveBeenCalled()
    })

    it("removes a sol-token2022 dynamic token once it is curated into default chaindata", async () => {
      const id = "solana-sol-token2022-So11111111111111111111111111111111111111112"
      const baseToken = {
        id,
        networkId: "solana",
        type: "sol-token2022",
        platform: "solana",
        decimals: 9,
        mintAddress: "So11111111111111111111111111111111111111112",
      }
      const dynamicToken = { ...baseToken, symbol: "DYN" } as Token
      const curatedToken = { ...baseToken, symbol: "T22" } as Token
      const data = makeChaindata({
        tokens: [...makeChaindata().tokens, curatedToken],
      })
      const provider = new ChaindataProvider({ persistedStorage: data })
      await provider.registerDynamicTokens([dynamicToken])

      await provider.syncDynamicTokens()

      const token = await firstValueFrom(provider.getTokenById$(id))
      expect(token!.symbol).toBe("T22")
    })

    it("replaces a stored runtime gamma token with its curated entry", async () => {
      const curatedToken = makeSubGammaToken({
        name: "Gamma 25 (curated)",
        logo: "https://example.com/gamma-25.svg",
      })
      const dynamicTokens$ = new ReplaySubject<Token[]>(1)
      dynamicTokens$.next([makeSubGammaToken({ name: "Gamma 25 (runtime)" })])
      const provider = new ChaindataProvider({
        persistedStorage: makeChaindata({ tokens: [...makeChaindata().tokens, curatedToken] }),
        dynamicTokens$,
      })

      await provider.syncDynamicTokens()

      expect(await firstValueFrom(dynamicTokens$)).toEqual([])
      const token = await firstValueFrom(provider.getTokenById$(GAMMA_25_ID))
      expect(token?.name).toBe("Gamma 25 (curated)")
      expect(token?.logo).toBe("https://example.com/gamma-25.svg")
    })

    it("does not drop a registration racing with a syncDynamicTokens rewrite", async () => {
      // a curated duplicate of the dynamic token forces syncDynamicTokens to write
      const dynamicToken = makeSolSplDynamicToken({ symbol: "DYN" })
      const curatedToken = makeSolSplDynamicToken({ symbol: "WSOL" })
      const data = makeChaindata({
        tokens: [...makeChaindata().tokens, curatedToken],
      })
      // observe the dynamic tokens list directly: without serialization, whichever
      // write lands last silently reverts the other one's effect
      const dynamicTokens$ = new ReplaySubject<Token[]>(1)
      dynamicTokens$.next([])
      const provider = new ChaindataProvider({ persistedStorage: data, dynamicTokens$ })
      await provider.registerDynamicTokens([dynamicToken])

      const newToken = makeEvmNativeToken({
        id: "42161-evm-native",
        networkId: "42161",
        symbol: "ETH",
      })
      await Promise.all([provider.syncDynamicTokens(), provider.registerDynamicTokens([newToken])])

      // both effects must hold: the new registration survived the sync rewrite,
      // and the sync's drop of the curated duplicate survived the registration
      const dynamicTokens = await firstValueFrom(dynamicTokens$)
      expect(dynamicTokens.some((t) => t.id === "42161-evm-native")).toBe(true)
      expect(dynamicTokens.some((t) => t.id === SOL_SPL_DYNAMIC_ID)).toBe(false)
    })

    const HOTKEY = "5FFApaS75bv5pJHfAp2FVLBj9ZaXuFDjEypsaBNc1wCfe52v"
    const POSITION_ID = subDTaoTokenId("polkadot", 24, HOTKEY)

    /** the subnet's token in chaindata */
    const makeSubnetToken = (subnetName: string, logo?: string) =>
      makeSubDTaoToken({
        id: subDTaoTokenId("polkadot", 24),
        netuid: 24,
        symbol: "ω",
        name: `SN24 | ${subnetName}`,
        subnetName,
        ...(logo ? { logo } : {}),
      }) as Token

    /** the per-hotkey copy the dtao balance module registers when it finds a position */
    const makePosition = (subnetName: string, logo?: string) =>
      ({ ...makeSubnetToken(subnetName, logo), id: POSITION_ID, hotkey: HOTKEY }) as Token

    const makeProvider = (subnetToken: Token, position: Token) => {
      const dynamicTokens$ = new ReplaySubject<Token[]>(1)
      dynamicTokens$.next([position])
      const writes: Token[][] = []
      dynamicTokens$.subscribe((tokens) => writes.push(tokens))
      const provider = new ChaindataProvider({
        persistedStorage: makeChaindata({ tokens: [...makeChaindata().tokens, subnetToken] }),
        dynamicTokens$,
      })
      // the first entry is the initial list
      return { provider, writes: () => writes.slice(1) }
    }

    it("copies a renamed subnet's metadata to its per-hotkey dtao tokens", async () => {
      const { provider, writes } = makeProvider(
        makeSubnetToken("ms.computer", "https://example.com/new.svg"),
        makePosition("Quasar", "https://example.com/old.svg")
      )

      await provider.syncDynamicTokens()

      expect(writes()).toHaveLength(1)
      const position = await firstValueFrom(provider.getTokenById$(POSITION_ID, "substrate-dtao"))
      expect(position).toMatchObject({
        id: POSITION_ID,
        hotkey: HOTKEY,
        name: "SN24 | ms.computer",
        subnetName: "ms.computer",
        logo: "https://example.com/new.svg",
      })
    })

    it("doesn't write per-hotkey dtao tokens that match their subnet", async () => {
      const withLogo = makeProvider(
        makeSubnetToken("ms.computer", "https://example.com/logo.svg"),
        makePosition("ms.computer", "https://example.com/logo.svg")
      )
      // a persisted copy of a logo-less subnet token has no logo key at all
      const withoutLogo = makeProvider(makeSubnetToken("ms.computer"), makePosition("ms.computer"))

      await withLogo.provider.syncDynamicTokens()
      await withoutLogo.provider.syncDynamicTokens()

      expect(withLogo.writes()).toEqual([])
      expect(withoutLogo.writes()).toEqual([])
    })

    it("keeps a per-hotkey dtao token whose subnet isn't in chaindata", async () => {
      const otherSubnet = makeSubDTaoToken({ id: subDTaoTokenId("polkadot", 65), netuid: 65 })
      const { provider, writes } = makeProvider(otherSubnet as Token, makePosition("Quasar"))

      await provider.syncDynamicTokens()

      expect(writes()).toEqual([])
      const position = await firstValueFrom(provider.getTokenById$(POSITION_ID, "substrate-dtao"))
      expect(position?.subnetName).toBe("Quasar")
    })
  })

  // ── Schema upgrade / recovery ───────────────────────────────────

  describe("schema upgrade simulation", () => {
    it("recovers from corrupted persisted data via github sync", async () => {
      const corrupted = makeLegacyPersistedData() as unknown as ChaindataStorage
      const provider = new ChaindataProvider({ persistedStorage: corrupted })

      // Keep a subscription alive so the github→storage pipeline stays active
      const emissions: unknown[] = []
      const sub = provider.networks$.subscribe((n) => emissions.push(n))

      try {
        // validation is chunked: the first emission arrives asynchronously
        await firstValueFrom(provider.networks$)

        // Initially either empty or stripped data (depending on schema strictness)
        const initialNetworks = emissions[0] as unknown[]
        expect(Array.isArray(initialNetworks)).toBe(true)

        // Push valid data from github → provider should recover
        const validData = makeChaindata()
        githubSubject.next(validData)

        const networks = await until(provider.networks$, (n) => n.length > 0)
        expect(networks.length).toBeGreaterThan(0)
      } finally {
        sub.unsubscribe()
      }
    })

    it("recovers from data with unknown token types via github sync", async () => {
      const unknownData = makeUnknownTokenTypeData() as unknown as ChaindataStorage
      const provider = new ChaindataProvider({ persistedStorage: unknownData })

      // Keep subscription alive
      const sub = provider.tokens$.subscribe(() => {})

      try {
        // Unknown token type fails schema → fallback to empty
        const initialTokens = await firstValueFrom(provider.tokens$)
        expect(Array.isArray(initialTokens)).toBe(true)

        // Push valid data from github
        const validData = makeChaindata()
        githubSubject.next(validData)

        const tokens = await until(provider.tokens$, (t) => t.length > 0)
        expect(tokens.length).toBeGreaterThan(0)
      } finally {
        sub.unsubscribe()
      }
    })
  })

  // ── Integration with GitHub sync ────────────────────────────────

  describe("integration with github sync", () => {
    it("updates storage and combined chaindata when github emits new data", async () => {
      const provider = new ChaindataProvider()

      // Keep subscription alive so the refCount-based pipeline stays connected
      const sub = provider.networks$.subscribe(() => {})

      try {
        // Initially empty
        const initialNetworks = await firstValueFrom(provider.networks$)
        expect(initialNetworks).toEqual([])

        // Push data from github
        const chaindata = makeChaindata()
        githubSubject.next(chaindata)

        const networks = await until(
          provider.networks$,
          (n) => n.length === chaindata.networks.length
        )
        expect(networks.length).toBe(chaindata.networks.length)
        expect(networks.some((n) => n.id === "polkadot")).toBe(true)

        const tokens = await firstValueFrom(provider.tokens$)
        expect(tokens.length).toBe(chaindata.tokens.length)

        // Verify storage was also updated
        const storage = await firstValueFrom(provider.storage$)
        expect(storage.networks).toEqual(chaindata.networks)
      } finally {
        sub.unsubscribe()
      }
    })
  })

  // ── Async getter methods ────────────────────────────────────────

  describe("async getter methods", () => {
    it("getNetworks returns all networks", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const networks = await provider.getNetworks()
      expect(networks.length).toBe(data.networks.length)
    })

    it("getTokens returns all tokens", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const tokens = await provider.getTokens()
      expect(tokens.length).toBe(data.tokens.length)
    })

    it("getTokenById returns the specific token", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const token = await provider.getTokenById("polkadot-substrate-native")
      expect(token).not.toBeNull()
      expect(token!.symbol).toBe("DOT")
    })

    it("getNetworkById returns the specific network", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const network = await provider.getNetworkById("polkadot")
      expect(network).not.toBeNull()
      expect(network!.name).toBe("Polkadot")
    })

    it("getMiniMetadatas returns all mini metadatas", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const metas = await provider.getMiniMetadatas()
      expect(metas.length).toBe(data.miniMetadatas.length)
    })
  })

  // ── Genesis hash methods ─────────────────────────────────────────

  describe("genesis hash methods", () => {
    const POLKADOT_GENESIS =
      "0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c3" as const

    it("getNetworkByGenesisHash returns network for known genesis hash", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const network = await provider.getNetworkByGenesisHash(POLKADOT_GENESIS)
      expect(network).not.toBeNull()
      expect(network!.id).toBe("polkadot")
      expect(network!.genesisHash).toBe(POLKADOT_GENESIS)
    })

    it("getNetworkByGenesisHash returns null for unknown genesis hash", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const network = await provider.getNetworkByGenesisHash("0xdeadbeef")
      expect(network).toBeNull()
    })

    it("getNetworksMapByGenesisHash returns a map keyed by genesis hash", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const map = await provider.getNetworksMapByGenesisHash()
      expect(map[POLKADOT_GENESIS]).toBeDefined()
      expect(map[POLKADOT_GENESIS]!.id).toBe("polkadot")
    })

    it("getNetworksMapByGenesisHash excludes networks without genesisHash", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const map = await provider.getNetworksMapByGenesisHash()
      // EthNetwork has no genesisHash; only polkadot networks should appear
      const keys = Object.keys(map)
      expect(keys.length).toBeGreaterThan(0)
      for (const network of Object.values(map)) {
        expect(network.platform).toBe("polkadot")
      }
    })

    it("getNetworkByGenesisHash finds second polkadot network", async () => {
      const kusama = makeDotNetwork({
        id: "kusama",
        name: "Kusama",
        genesisHash: "0xb0a8d493285c2df73290dfb7e61f870f17b41801197a149ca93654499ea3dafe",
      })
      const data = makeChaindata({
        networks: [makeDotNetwork(), kusama, makeEthNetwork()],
      })
      const provider = new ChaindataProvider({ persistedStorage: data })

      const network = await provider.getNetworkByGenesisHash(
        "0xb0a8d493285c2df73290dfb7e61f870f17b41801197a149ca93654499ea3dafe"
      )
      expect(network).not.toBeNull()
      expect(network!.id).toBe("kusama")
    })
  })

  // ── ID listing methods ───────────────────────────────────────────

  describe("ID listing methods", () => {
    it("getNetworkIds returns all network IDs", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const ids = await provider.getNetworkIds()
      expect(ids).toContain("polkadot")
      expect(ids).toContain("1")
      expect(ids.length).toBe(data.networks.length)
    })

    it("getNetworkIds filters by platform", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const dotIds = await provider.getNetworkIds("polkadot")
      expect(dotIds).toContain("polkadot")
      expect(dotIds).not.toContain("1")

      const ethIds = await provider.getNetworkIds("ethereum")
      expect(ethIds).toContain("1")
      expect(ethIds).not.toContain("polkadot")
    })

    it("getTokenIds returns all token IDs", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const ids = await provider.getTokenIds()
      expect(ids).toContain("polkadot-substrate-native")
      expect(ids).toContain("1-evm-native")
      expect(ids.length).toBe(data.tokens.length)
    })

    it("getTokenIds filters by type", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const subIds = await provider.getTokenIds("substrate-native")
      expect(subIds).toContain("polkadot-substrate-native")
      expect(subIds).not.toContain("1-evm-native")

      const evmIds = await provider.getTokenIds("evm-native")
      expect(evmIds).toContain("1-evm-native")
      expect(evmIds).not.toContain("polkadot-substrate-native")
    })

    it("getNetworkIds returns empty array for empty provider", async () => {
      const provider = new ChaindataProvider()
      const ids = await provider.getNetworkIds()
      expect(ids).toEqual([])
    })

    it("getTokenIds returns empty array for empty provider", async () => {
      const provider = new ChaindataProvider()
      const ids = await provider.getTokenIds()
      expect(ids).toEqual([])
    })
  })

  // ── Mini metadata by ID ──────────────────────────────────────────

  describe("mini metadata by ID", () => {
    it("miniMetadataById returns metadata for known ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const meta = await provider.miniMetadataById("substrate-native-polkadot")
      expect(meta).not.toBeNull()
      expect(meta!.id).toBe("substrate-native-polkadot")
      expect(meta!.chainId).toBe("polkadot")
    })

    it("miniMetadataById returns null for unknown ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const meta = await provider.miniMetadataById("nonexistent")
      expect(meta).toBeNull()
    })
  })

  // ── Token type filtering ─────────────────────────────────────────

  describe("token type filtering", () => {
    it("getTokens('substrate-native') returns only substrate native tokens", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const tokens = await provider.getTokens("substrate-native")
      expect(tokens.length).toBeGreaterThan(0)
      expect(tokens.every((t) => t.type === "substrate-native")).toBe(true)
    })

    it("getTokens with type that has no matches returns empty array", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const tokens = await provider.getTokens("evm-erc20")
      expect(tokens).toEqual([])
    })
  })

  // ── Edge cases ───────────────────────────────────────────────────

  describe("edge cases", () => {
    it("getNetworkById returns null for non-existent ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const network = await provider.getNetworkById("does-not-exist")
      expect(network).toBeNull()
    })

    it("getTokenById returns null for non-existent ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const token = await provider.getTokenById("does-not-exist")
      expect(token).toBeNull()
    })

    it("miniMetadataById returns null for empty string ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const meta = await provider.miniMetadataById("")
      expect(meta).toBeNull()
    })

    it("getNetworksMapById returns map keyed by network ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const map = await provider.getNetworksMapById()
      expect(map.polkadot).toBeDefined()
      expect(map.polkadot!.name).toBe("Polkadot")
      expect(map["1"]).toBeDefined()
      expect(map["1"]!.name).toBe("Ethereum Mainnet")
    })

    it("getTokensMapById returns map keyed by token ID", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const map = await provider.getTokensMapById()
      expect(map["polkadot-substrate-native"]).toBeDefined()
      expect(map["polkadot-substrate-native"]!.symbol).toBe("DOT")
      expect(map["1-evm-native"]).toBeDefined()
      expect(map["1-evm-native"]!.symbol).toBe("ETH")
    })
  })

  // ── Reference stability (chunked pipeline regression tests) ─────

  describe("reference stability", () => {
    it("skips the storage update when github re-serves the stored data", async () => {
      const validation = await parseChaindataFileChunked(makeChaindata())
      if (!validation.success) throw new Error("fixture failed schema validation")
      const provider = new ChaindataProvider({ persistedStorage: validation.data })

      const tokenEmissions: unknown[] = []
      const networkEmissions: unknown[] = []
      const sub1 = provider.tokens$.subscribe((t) => tokenEmissions.push(t))
      const sub2 = provider.networks$.subscribe((n) => networkEmissions.push(n))
      const debug = vi.spyOn(log, "debug")

      try {
        await firstValueFrom(provider.tokens$)
        expect(tokenEmissions).toHaveLength(1)
        debug.mockClear()

        // github serves schema-validated data, like fetchChaindata does
        githubSubject.next(structuredClone(validation.data))

        await vi.waitFor(() =>
          expect(debug).toHaveBeenCalledWith(expect.stringContaining("No db updates needed"))
        )

        expect(tokenEmissions).toHaveLength(1)
        expect(networkEmissions).toHaveLength(1)
      } finally {
        sub1.unsubscribe()
        sub2.unsubscribe()
        debug.mockRestore()
      }
    })

    it("does not re-emit tokens$/networks$ when a storage update re-validates to equal data", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const tokenEmissions: unknown[] = []
      const networkEmissions: unknown[] = []
      const sub1 = provider.tokens$.subscribe((t) => tokenEmissions.push(t))
      const sub2 = provider.networks$.subscribe((n) => networkEmissions.push(n))
      const debug = vi.spyOn(log, "debug")

      try {
        await firstValueFrom(provider.tokens$)
        expect(tokenEmissions).toHaveLength(1)
        debug.mockClear()

        // the raw fixture lacks the keys the schema adds, so it differs from the validated
        // storage and goes through a storage update, re-validation and a full merge
        githubSubject.next(makeChaindata())

        await vi.waitFor(() =>
          expect(debug).toHaveBeenCalledWith(expect.stringContaining("Updating chaindata in DB"))
        )
        await vi.waitFor(() =>
          expect(debug).toHaveBeenCalledWith(
            expect.stringContaining("Combined chaindata merge"),
            expect.anything()
          )
        )

        expect(tokenEmissions).toHaveLength(1)
        expect(networkEmissions).toHaveLength(1)
      } finally {
        sub1.unsubscribe()
        sub2.unsubscribe()
        debug.mockRestore()
      }
    })

    it("keeps per-item references stable for unchanged items when other items change", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const sub = provider.tokens$.subscribe(() => {})
      try {
        const tokensBefore = await firstValueFrom(provider.tokens$)
        const dotBefore = tokensBefore.find((t) => t.id === "polkadot-substrate-native")

        // change ONE token (the eth one) via github — the dot token must keep its reference
        const updated = makeChaindata()
        updated.tokens = updated.tokens.map((t) =>
          t.id === "1-evm-native" ? { ...t, symbol: "WETH" } : t
        ) as typeof updated.tokens
        githubSubject.next(updated)

        const tokensAfter = await until(provider.tokens$, (t) => t !== tokensBefore)
        const dotAfter = tokensAfter.find((t) => t.id === "polkadot-substrate-native")
        const ethAfter = tokensAfter.find((t) => t.id === "1-evm-native")

        expect(tokensAfter).not.toBe(tokensBefore)
        expect(ethAfter?.symbol).toBe("WETH")
        expect(dotAfter).toBe(dotBefore)
      } finally {
        sub.unsubscribe()
      }
    })

    it("getTokensMapById$ returns the same map reference while data is unchanged", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const sub = provider.tokens$.subscribe(() => {})
      try {
        const map1 = await firstValueFrom(provider.getTokensMapById$())
        const map2 = await firstValueFrom(provider.getTokensMapById$())
        expect(map1).toBe(map2)
      } finally {
        sub.unsubscribe()
      }
    })

    it("emits output deep-equal to the data it was given", async () => {
      const data = makeChaindata()
      const provider = new ChaindataProvider({ persistedStorage: data })

      const tokens = await firstValueFrom(provider.tokens$)
      const networks = await firstValueFrom(provider.networks$)
      const miniMetadatas = await firstValueFrom(provider.miniMetadatas$)

      // merged output carries __isCustom/__isKnown/__isTestnet flags; content must match
      expect(tokens.map((t) => ({ id: t.id, symbol: t.symbol }))).toEqual(
        data.tokens.map((t) => ({ id: t.id, symbol: t.symbol }))
      )
      expect(networks.map((n) => n.id).sort()).toEqual(data.networks.map((n) => n.id).sort())
      expect(miniMetadatas).toEqual(data.miniMetadatas)
    })
  })
})
