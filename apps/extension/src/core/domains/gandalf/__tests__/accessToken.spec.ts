import { createGandalfAuthorization, createGandalfFetch } from "@common/createGandalfFetch"
import { ed25519 } from "@noble/curves/ed25519.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ExtensionStore } from "../../../handlers/stores"
import { bytesToHex } from "../client"
import type { GandalfStoreData } from "../store"

const mocks = vi.hoisted(() => ({
  store: { get: vi.fn(), set: vi.fn() },
  registerInstall: vi.fn(),
  requestAccessToken: vi.fn(),
  realClient: null as typeof import("../client") | null,
}))

vi.mock("../store", () => ({ gandalfStore: mocks.store }))
vi.mock("../client", async (importOriginal) => {
  mocks.realClient = await importOriginal<typeof import("../client")>()
  return {
    ...mocks.realClient,
    registerInstall: mocks.registerInstall,
    requestAccessToken: mocks.requestAccessToken,
  }
})
vi.mock("@common/log", () => ({ log: { debug: vi.fn(), error: vi.fn(), warn: vi.fn() } }))

const TTL_S = 300
const SECOND = 1000
const MINUTE = 60 * SECOND

type Deferred = { resolve: () => void }

let trueOffsetMs = 0
const trueNow = () => Date.now() + trueOffsetMs

let server: {
  latencyMs: number
  failure: Error | null
  hang: Deferred[] | null
  skewRejection: { maxSkewMs: number; error: Error } | null
}
let minted: { token: string; expMs: number }[]
let sent: { token: string; atMs: number }[]

async function importFresh() {
  vi.resetModules()
  const { getAccessToken } = await import("../accessToken")
  const { registrations$ } = await import("../registration")
  const { GandalfRequestError } = await import("../client")
  const { GandalfHandler } = await import("../handler")
  return { getAccessToken, registrations$, GandalfRequestError, GandalfHandler }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-10-28T00:00:00.000Z"))
  vi.clearAllMocks()
  trueOffsetMs = 0
  server = { latencyMs: 0, failure: null, hang: null, skewRejection: null }
  minted = []
  sent = []
  mocks.store.get.mockResolvedValue({ installId: "inst-1", privateKeyHex: "aabb" })
  mocks.requestAccessToken.mockImplementation(async () => {
    const issuedMs = trueNow()
    if (server.hang) await new Promise<void>((resolve) => server.hang?.push({ resolve }))
    if (server.latencyMs) await new Promise((resolve) => setTimeout(resolve, server.latencyMs))
    if (server.failure) throw server.failure
    if (server.skewRejection && Math.abs(trueOffsetMs) > server.skewRejection.maxSkewMs)
      throw server.skewRejection.error
    const token = `jwt-${minted.length + 1}`
    minted.push({ token, expMs: Math.floor(issuedMs / SECOND) * SECOND + TTL_S * SECOND })
    return { accessToken: token, expiresIn: TTL_S }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const releaseHungRequests = () => {
  const hang = server.hang ?? []
  server.hang = null
  for (const { resolve } of hang) resolve()
}

const expOf = (token: string) => minted.find((mint) => mint.token === token)?.expMs ?? 0
const expired = () => sent.filter((send) => send.atMs >= expOf(send.token))
const mints = () => mocks.requestAccessToken.mock.calls.length

const read = (getAccessToken: () => Promise<string>) =>
  getAccessToken().then(
    (token) => {
      sent.push({ token, atMs: trueNow() })
      return token
    },
    (error: Error) => error
  )

async function readEverySecond(getAccessToken: () => Promise<string>, seconds: number) {
  const reads: Promise<string | Error>[] = []
  for (let second = 0; second < seconds; second++) {
    reads.push(read(getAccessToken))
    await vi.advanceTimersByTimeAsync(SECOND)
  }
  await vi.advanceTimersByTimeAsync(server.latencyMs)
  return Promise.all(reads)
}

describe("getAccessToken", () => {
  it("serves one fresh token per window to unheld reads at 1/s for 16 minutes", async () => {
    const { getAccessToken } = await importFresh()

    const results = await readEverySecond(getAccessToken, 16 * 60)

    expect(results.every((result) => typeof result === "string")).toBe(true)
    expect(sent).toHaveLength(960)
    expect(mints()).toBeLessThanOrEqual(5)
    expect(mints()).toBeGreaterThanOrEqual(4)
    expect(expired()).toEqual([])
  })

  it("counts freshness from request start when the mint takes 30 seconds", async () => {
    server.latencyMs = 30 * SECOND
    const { getAccessToken } = await importFresh()

    const results = await readEverySecond(getAccessToken, 16 * 60)

    expect(results.every((result) => typeof result === "string")).toBe(true)
    expect(mints()).toBeLessThanOrEqual(5)
    expect(expired()).toEqual([])
  })

  it("joins concurrent reads onto one mint", async () => {
    server.latencyMs = 2 * SECOND
    const { getAccessToken } = await importFresh()

    const reads = Array.from({ length: 10 }, () => read(getAccessToken))
    await vi.advanceTimersByTimeAsync(2 * SECOND)
    const tokens = await Promise.all(reads)

    expect(mints()).toBe(1)
    expect(new Set(tokens)).toEqual(new Set(["jwt-1"]))

    for (let batch = 0; batch < 48; batch++) {
      const batchReads = Array.from({ length: 10 }, () => read(getAccessToken))
      await vi.advanceTimersByTimeAsync(20 * SECOND)
      await Promise.all(batchReads)
    }
    expect(mints()).toBeLessThanOrEqual(5)
    expect(expired()).toEqual([])
  })

  it("mints again after an hour of sleep that paused the monotonic clock", async () => {
    const { getAccessToken } = await importFresh()

    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    await vi.advanceTimersByTimeAsync(100 * SECOND)
    vi.setSystemTime(Date.now() + 60 * MINUTE)

    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    await vi.advanceTimersByTimeAsync(100 * SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    expect(mints()).toBe(2)
    expect(expired()).toEqual([])
  })

  it("refreshes on time when the wall clock moves back 150 seconds", async () => {
    const { getAccessToken } = await importFresh()

    await readEverySecond(getAccessToken, 200)
    vi.setSystemTime(Date.now() - 150 * SECOND)
    trueOffsetMs += 150 * SECOND
    await readEverySecond(getAccessToken, 760)

    expect(sent).toHaveLength(960)
    expect(mints()).toBeLessThanOrEqual(5)
    expect(expired()).toEqual([])
  })

  it("refreshes on time when the wall clock moves back an hour", async () => {
    const { getAccessToken } = await importFresh()

    await readEverySecond(getAccessToken, 100)
    vi.setSystemTime(Date.now() - 60 * MINUTE)
    trueOffsetMs += 60 * MINUTE
    await readEverySecond(getAccessToken, 860)

    expect(sent).toHaveLength(960)
    expect(mints()).toBeLessThanOrEqual(5)
    expect(expired()).toEqual([])
  })

  it("keeps a one second reserve for Gandalf flooring exp to whole seconds", async () => {
    vi.setSystemTime(new Date("2026-10-28T00:00:00.900Z"))
    const { getAccessToken } = await importFresh()

    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    expect(expOf("jwt-1") - Date.now()).toBe(299_100)

    await vi.advanceTimersByTimeAsync(238_900)
    await expect(read(getAccessToken)).resolves.toBe("jwt-1")

    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    expect(sent[1].atMs + 59_900).toBeLessThan(expOf("jwt-1"))
  })

  it("returns a different token to reads five minutes apart", async () => {
    const { getAccessToken } = await importFresh()

    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    expect(expired()).toEqual([])
  })

  it("counts freshness from request start when the reply arrives two minutes late", async () => {
    server.hang = []
    const { getAccessToken } = await importFresh()

    const first = read(getAccessToken)
    await vi.advanceTimersByTimeAsync(120 * SECOND)
    releaseHungRequests()
    await expect(first).resolves.toBe("jwt-1")

    await vi.advanceTimersByTimeAsync(118 * SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    expect(mints()).toBe(2)
    expect(expired()).toEqual([])
  })

  it("sits in backoff while the issuer rejects a skewed clock, then recovers", async () => {
    const { getAccessToken, GandalfRequestError } = await importFresh()
    server.skewRejection = {
      maxSkewMs: 240 * SECOND,
      error: new GandalfRequestError("Gandalf token request failed (401): stale timestamp", 401),
    }

    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    vi.setSystemTime(Date.now() - 60 * MINUTE)
    trueOffsetMs += 60 * MINUTE
    const results = await readEverySecond(getAccessToken, 600)

    const served = results.filter((result) => result === "jwt-1")
    const rejected = results.filter((result) => result === server.skewRejection?.error)
    expect(served.length + rejected.length).toBe(600)
    expect(served).toHaveLength(239)
    expect(mints()).toBeGreaterThanOrEqual(13)
    expect(mints()).toBeLessThanOrEqual(14)
    expect(expired()).toEqual([])

    vi.setSystemTime(Date.now() + 60 * MINUTE)
    trueOffsetMs = 0
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
  })

  it("does not stretch a backoff when the wall clock moves back", async () => {
    const { getAccessToken, GandalfRequestError } = await importFresh()
    server.failure = new GandalfRequestError("Gandalf token request failed (503)", 503)

    await expect(read(getAccessToken)).resolves.toBe(server.failure)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    vi.setSystemTime(Date.now() - 60 * MINUTE)
    trueOffsetMs += 60 * MINUTE
    server.failure = null

    await vi.advanceTimersByTimeAsync(19 * SECOND)
    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(mints()).toBe(1)
    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    expect(mints()).toBe(2)
  })

  it("backs off after the token request hits its own 30 second timeout", async () => {
    const client = await vi.importActual<typeof import("../client")>("../client")
    mocks.requestAccessToken.mockImplementation(client.requestAccessToken)
    mocks.store.get.mockResolvedValue({
      installId: "inst-1",
      privateKeyHex: bytesToHex(ed25519.utils.randomSecretKey()),
    })
    const timeouts: { ms: number; controller: AbortController }[] = []
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController()
      timeouts.push({ ms, controller })
      return controller.signal
    })
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) =>
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason))
          )
      )
      .mockResolvedValue(
        new Response(JSON.stringify({ accessToken: "jwt-after-timeout", expiresIn: TTL_S }))
      )
    vi.stubGlobal("fetch", fetchMock)
    const { getAccessToken } = await importFresh()

    const first = read(getAccessToken)
    await vi.advanceTimersByTimeAsync(30 * SECOND)
    expect(timeouts.map(({ ms }) => ms)).toEqual([30_000])
    timeouts[0].controller.abort(new DOMException("The operation timed out.", "TimeoutError"))
    const error = await first
    expect(error).toBeInstanceOf(Error)

    await vi.advanceTimersByTimeAsync(29 * SECOND)
    await expect(read(getAccessToken)).resolves.toBe(error)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-after-timeout")
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(timeouts).toHaveLength(2)
  })

  it.each([
    { status: 401, retryAfter: undefined, attempts: 10 },
    { status: 403, retryAfter: undefined, attempts: 10 },
    { status: 429, retryAfter: 60, attempts: 5 },
    { status: 429, retryAfter: 5, attempts: 10 },
    { status: 503, retryAfter: undefined, attempts: 10 },
  ])(
    "makes one attempt per backoff window when /v1/token fails with $status (Retry-After $retryAfter)",
    async ({ status, retryAfter, attempts }) => {
      const { getAccessToken, GandalfRequestError } = await importFresh()
      server.failure = new GandalfRequestError(
        `Gandalf token request failed (${status})`,
        status,
        retryAfter
      )

      const results = await readEverySecond(getAccessToken, 5 * 60)

      expect(results.every((result) => result === server.failure)).toBe(true)
      expect(mints()).toBe(attempts)

      server.failure = null
      await vi.advanceTimersByTimeAsync(60 * SECOND)
      await expect(read(getAccessToken)).resolves.toBe("jwt-1")
      await expect(read(getAccessToken)).resolves.toBe("jwt-1")
      expect(mints()).toBe(attempts + 1)
    }
  )

  it("caps a day-long Retry-After at ten minutes", async () => {
    const { getAccessToken, GandalfRequestError } = await importFresh()
    server.failure = new GandalfRequestError("Gandalf token request failed (429)", 429, 86_400)

    const results = await readEverySecond(getAccessToken, 10 * 60)

    expect(results.every((result) => result === server.failure)).toBe(true)
    expect(mints()).toBe(1)

    server.failure = null
    await expect(read(getAccessToken)).resolves.toBe("jwt-1")
    expect(mints()).toBe(2)
  })

  it("backs off after a registration failure", async () => {
    mocks.store.get.mockResolvedValue({ installId: null, privateKeyHex: null })
    const { getAccessToken, GandalfRequestError } = await importFresh()
    const failure = new GandalfRequestError("Gandalf registration failed (500)", 500)
    mocks.registerInstall.mockRejectedValue(failure)

    await readEverySecond(getAccessToken, 29)

    expect(mocks.registerInstall).toHaveBeenCalledTimes(1)
    expect(mints()).toBe(0)
  })

  it("keeps one request in flight while callers give up their 10 second wait", async () => {
    server.hang = []
    const { getAccessToken } = await importFresh()
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("ok"))
    vi.stubGlobal("fetch", fetchMock)
    const gandalfFetch = createGandalfFetch(getAccessToken)

    const requests: Promise<Response>[] = []
    for (let i = 0; i < 6; i++) {
      requests.push(gandalfFetch("https://api.example/resource"))
      await vi.advanceTimersByTimeAsync(10 * SECOND)
    }
    await Promise.all(requests)

    expect(mints()).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(6)
    for (const [, init] of fetchMock.mock.calls)
      expect(new Headers(init?.headers).has("Authorization")).toBe(false)

    releaseHungRequests()
    await vi.advanceTimersByTimeAsync(0)

    await gandalfFetch("https://api.example/resource")
    expect(mints()).toBe(1)
    const [, init] = fetchMock.mock.calls[6]
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer jwt-1")
    vi.unstubAllGlobals()
  })

  it("treats a reply that is stale on arrival as a failure", async () => {
    server.hang = []
    const { getAccessToken } = await importFresh()

    const first = read(getAccessToken)
    await vi.advanceTimersByTimeAsync(250 * SECOND)
    releaseHungRequests()
    await expect(first).resolves.toBeInstanceOf(Error)

    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(mints()).toBe(1)
    await vi.advanceTimersByTimeAsync(30 * SECOND)
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    expect(sent).toHaveLength(1)
  })

  it("shares one acquisition and one backoff between the background and the UI", async () => {
    server.latencyMs = SECOND
    const { getAccessToken, GandalfHandler, GandalfRequestError } = await importFresh()
    const handler = new GandalfHandler({} as ExtensionStore)
    const uiRead = () =>
      handler.handle("1", "pri(gandalf.accessToken.get)", null, {} as chrome.runtime.Port)

    const ui = uiRead()
    const background = getAccessToken()
    await vi.advanceTimersByTimeAsync(SECOND)
    expect(await Promise.all([ui, background])).toEqual(["jwt-1", "jwt-1"])
    expect(mints()).toBe(1)

    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    server.failure = new GandalfRequestError("Gandalf token request failed (503)", 503)
    const failedUi = uiRead()
    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(failedUi).resolves.toBeNull()
    await expect(getAccessToken()).rejects.toBe(server.failure)
    await expect(uiRead()).resolves.toBeNull()
    expect(mints()).toBe(2)
  })

  it("feeds the LI.FI authorization hook", async () => {
    const { getAccessToken, GandalfRequestError } = await importFresh()
    const getAuthorization = createGandalfAuthorization(getAccessToken)

    await expect(getAuthorization()).resolves.toBe("Bearer jwt-1")

    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    server.failure = new GandalfRequestError("Gandalf token request failed (401)", 401)
    await expect(getAuthorization()).resolves.toBeUndefined()
    await expect(getAuthorization()).resolves.toBeUndefined()
    expect(mints()).toBe(2)
  })
})

describe("registration", () => {
  it("registers when no credentials are stored and reports the proof of work", async () => {
    mocks.store.get.mockResolvedValue({ installId: null, privateKeyHex: null })
    mocks.registerInstall.mockResolvedValue({
      installId: "new-inst",
      privateKeyHex: "ccdd",
      proofOfWork: { durationMs: 1234, difficulty: 18 },
    })
    const { getAccessToken, registrations$ } = await importFresh()
    const registrations: unknown[] = []
    registrations$.subscribe((registration) => registrations.push(registration))

    await expect(getAccessToken()).resolves.toBe("jwt-1")

    expect(mocks.registerInstall).toHaveBeenCalledTimes(1)
    expect(mocks.store.set).toHaveBeenCalledWith({ installId: "new-inst", privateKeyHex: "ccdd" })
    expect(mocks.requestAccessToken).toHaveBeenCalledWith("new-inst", "ccdd", Date.now())
    expect(registrations).toEqual([
      { proofOfWork: { durationMs: 1234, difficulty: 18 }, replacesLostInstall: false },
    ])
  })

  it("keeps credentials that appeared while registration was in flight", async () => {
    mocks.store.get
      .mockResolvedValueOnce({ installId: null, privateKeyHex: null })
      .mockResolvedValueOnce({ installId: "seeded-inst", privateKeyHex: "1122" })
    mocks.registerInstall.mockResolvedValue({
      installId: "new-inst",
      privateKeyHex: "ccdd",
      proofOfWork: { durationMs: 1, difficulty: 1 },
    })
    const { getAccessToken } = await importFresh()

    await expect(getAccessToken()).resolves.toBe("jwt-1")

    expect(mocks.store.set).not.toHaveBeenCalled()
    expect(mocks.requestAccessToken).toHaveBeenCalledWith("seeded-inst", "1122", Date.now())
  })

  it("does not register when credentials exist", async () => {
    const { getAccessToken } = await importFresh()

    await expect(getAccessToken()).resolves.toBe("jwt-1")

    expect(mocks.registerInstall).not.toHaveBeenCalled()
  })
})

describe("recovery from a rejected token request", () => {
  const MAX_SKEW_S = 240
  const MAX_TOKEN_REQUESTS = 20

  let gandalf: {
    sendsCodes: boolean
    knownInstalls: Set<string>
    forgetsNewInstalls: boolean
    misreportsServerTimeS: number
    rejectsAll: { code: string; message: string } | null
    refusesRegistrationForS: number | null
    registrations: number
    tokenRequests: { installId: string; timestamp: number }[]
  }
  let stored: GandalfStoreData

  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  const unauthorised = (code: string, message: string, extra: object = {}) =>
    reply(401, { error: "unauthorized", message, ...(gandalf.sendsCodes && { code, ...extra }) })

  const fakeGandalf = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname
    if (path === "/v1/challenge") return reply(200, { challenge: "c", difficulty: 0, expiresAt: 0 })
    if (path === "/v1/install/register") {
      if (gandalf.refusesRegistrationForS !== null)
        return new Response(JSON.stringify({ message: "Too many registrations" }), {
          status: 429,
          headers: { "Retry-After": String(gandalf.refusesRegistrationForS) },
        })
      const installId = `inst-${++gandalf.registrations + 1}`
      if (!gandalf.forgetsNewInstalls) gandalf.knownInstalls.add(installId)
      return reply(200, { installId })
    }
    if (gandalf.tokenRequests.length >= MAX_TOKEN_REQUESTS)
      throw new Error("The fake server got more token requests than any test expects")
    const { installId, timestamp } = JSON.parse(String(init?.body))
    gandalf.tokenRequests.push({ installId, timestamp: Number(timestamp) })
    const serverTime = Math.floor(trueNow() / SECOND)
    if (!gandalf.knownInstalls.has(installId))
      return unauthorised("install_not_found", "Install not found")
    if (Math.abs(Number(timestamp) - serverTime) > MAX_SKEW_S)
      return unauthorised("timestamp_out_of_range", "Invalid signature or timestamp", {
        serverTime: serverTime + gandalf.misreportsServerTimeS,
      })
    if (gandalf.rejectsAll) return unauthorised(gandalf.rejectsAll.code, gandalf.rejectsAll.message)
    return reply(200, { accessToken: `jwt-${gandalf.tokenRequests.length}`, expiresIn: TTL_S })
  }

  const skewClientClock = (ms: number) => {
    vi.setSystemTime(Date.now() + ms)
    trueOffsetMs -= ms
  }

  const tokenRequestInstalls = () => gandalf.tokenRequests.map(({ installId }) => installId)

  async function expectOneAttemptPerBackoff(
    getAccessToken: () => Promise<string>,
    requestsPerAttempt: number
  ) {
    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(gandalf.tokenRequests).toHaveLength(requestsPerAttempt)

    await vi.advanceTimersByTimeAsync(29 * SECOND)
    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(gandalf.tokenRequests).toHaveLength(requestsPerAttempt)

    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(gandalf.tokenRequests).toHaveLength(2 * requestsPerAttempt)
  }

  beforeEach(() => {
    gandalf = {
      sendsCodes: true,
      knownInstalls: new Set(["inst-1"]),
      forgetsNewInstalls: false,
      misreportsServerTimeS: 0,
      rejectsAll: null,
      refusesRegistrationForS: null,
      registrations: 0,
      tokenRequests: [],
    }
    stored = { installId: "inst-1", privateKeyHex: bytesToHex(ed25519.utils.randomSecretKey()) }
    mocks.store.get.mockImplementation(async () => stored)
    mocks.store.set.mockImplementation(async (data: Partial<GandalfStoreData>) => {
      stored = { ...stored, ...data }
    })
    mocks.registerInstall.mockImplementation(() => mocks.realClient?.registerInstall())
    mocks.requestAccessToken.mockImplementation(
      (...args: Parameters<typeof import("../client").requestAccessToken>) =>
        mocks.realClient?.requestAccessToken(...args)
    )
    vi.stubGlobal("fetch", vi.fn(fakeGandalf))
  })

  it.each([
    ["today's server, which says so only in its message", false],
    ["a server that sends a code", true],
  ])("registers again when %s that it lost the install", async (_, sendsCodes) => {
    gandalf.sendsCodes = sendsCodes
    gandalf.knownInstalls.clear()
    const { getAccessToken, registrations$ } = await importFresh()
    const registrations: { replacesLostInstall: boolean }[] = []
    registrations$.subscribe((registration) => registrations.push(registration))

    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    expect(registrations).toMatchObject([{ replacesLostInstall: true }])

    expect(tokenRequestInstalls()).toEqual(["inst-1", "inst-2"])
    expect(stored.installId).toBe("inst-2")
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    await expect(read(getAccessToken)).resolves.toBe("jwt-3")
    expect(gandalf.registrations).toBe(1)
  })

  it("registers again at most once per acquisition, then backs off", async () => {
    gandalf.knownInstalls.clear()
    gandalf.forgetsNewInstalls = true
    const { getAccessToken } = await importFresh()

    await expectOneAttemptPerBackoff(getAccessToken, 2)

    expect(gandalf.registrations).toBe(2)
    expect(tokenRequestInstalls()).toEqual(["inst-1", "inst-2", "inst-2", "inst-3"])
  })

  it("keeps the stored install and waits as the server asks when registering again fails", async () => {
    gandalf.knownInstalls.clear()
    gandalf.refusesRegistrationForS = 120
    const storedBefore = { ...stored }
    const { getAccessToken, registrations$ } = await importFresh()
    const registrations: unknown[] = []
    registrations$.subscribe((registration) => registrations.push(registration))

    await expect(read(getAccessToken)).resolves.toMatchObject({ status: 429, retryAfter: 120 })
    expect(stored).toEqual(storedBefore)
    expect(registrations).toEqual([])
    expect(gandalf.tokenRequests).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(119 * SECOND)
    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(gandalf.tokenRequests).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(SECOND)
    await expect(read(getAccessToken)).resolves.toBeInstanceOf(Error)
    expect(gandalf.tokenRequests).toHaveLength(2)
    expect(stored).toEqual(storedBefore)
  })

  it("signs with the server's clock after a timestamp rejection and keeps it", async () => {
    skewClientClock(-60 * MINUTE)
    const { getAccessToken } = await importFresh()

    await expect(read(getAccessToken)).resolves.toBe("jwt-2")
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    await expect(read(getAccessToken)).resolves.toBe("jwt-3")

    expect(gandalf.tokenRequests).toHaveLength(3)
    const lastSignedAt = gandalf.tokenRequests[2].timestamp * SECOND
    expect(Math.abs(lastSignedAt - trueNow())).toBeLessThan(2 * SECOND)
    expect(gandalf.registrations).toBe(0)
  })

  it("recovers from a lost install and a skewed clock in one acquisition", async () => {
    gandalf.knownInstalls.clear()
    skewClientClock(-60 * MINUTE)
    const { getAccessToken } = await importFresh()

    await expect(read(getAccessToken)).resolves.toBe("jwt-3")

    expect(tokenRequestInstalls()).toEqual(["inst-1", "inst-2", "inst-2"])
    expect(gandalf.registrations).toBe(1)
  })

  it("follows the server's clock when it moves in either direction", async () => {
    skewClientClock(30 * MINUTE)
    const { getAccessToken } = await importFresh()
    await expect(read(getAccessToken)).resolves.toBe("jwt-2")

    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    skewClientClock(-90 * MINUTE)
    await expect(read(getAccessToken)).resolves.toBe("jwt-4")
    expect(gandalf.tokenRequests).toHaveLength(4)
  })

  it("retries a timestamp rejection once per acquisition, then backs off", async () => {
    skewClientClock(-60 * MINUTE)
    gandalf.misreportsServerTimeS = 3600
    const { getAccessToken } = await importFresh()

    await expectOneAttemptPerBackoff(getAccessToken, 2)
  })

  it("backs off without a retry when today's server rejects a skewed clock", async () => {
    gandalf.sendsCodes = false
    skewClientClock(-60 * MINUTE)
    const { getAccessToken } = await importFresh()

    await expectOneAttemptPerBackoff(getAccessToken, 1)

    expect(gandalf.registrations).toBe(0)
  })

  it.each([
    { code: "invalid_signature", message: "Invalid signature or timestamp" },
    { code: "nonce_reused", message: "Nonce already used" },
    { code: "a_code_we_do_not_know", message: "Something else" },
  ])("backs off without a retry on $code", async (rejection) => {
    gandalf.rejectsAll = rejection
    const { getAccessToken } = await importFresh()

    await expectOneAttemptPerBackoff(getAccessToken, 1)

    expect(gandalf.registrations).toBe(0)
    expect(stored.installId).toBe("inst-1")
  })
})
