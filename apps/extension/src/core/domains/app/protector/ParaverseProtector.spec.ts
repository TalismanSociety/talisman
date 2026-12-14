import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest"

const mockBlobStores = vi.hoisted(() => new Map<string, unknown>())

const mockMetamaskStalelist = {
  data: {
    allowlist: ["polkadot.js.org"],
    blocklist: ["badsite.com", "an.other-badsite.io"],
    blocklistPaths: ["sites.google.com/view/1incha", "sites.google.com/view/other-phish"],
    fuzzylist: [],
    tolerance: 2,
    version: 1,
  },
}

// Mock the blob store so no real IndexedDB is needed (hoisted before imports)
vi.mock("../../../db/blobs", () => {
  return {
    getBlobStore: vi.fn((id: string) => ({
      set: vi.fn(async (data: unknown) => {
        mockBlobStores.set(id, data)
      }),
      get: vi.fn(async () => mockBlobStores.get(id) ?? null),
    })),
  }
})

// Mock fetch globally
const mockFetch = vi.fn<typeof fetch>()
vi.stubGlobal("fetch", mockFetch)

function fetchInputToString(input: Parameters<typeof fetch>[0]) {
  return typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
}

function setDefaultFetchResponses() {
  mockFetch.mockImplementation(async (input) => {
    const url = fetchInputToString(input)
    if (url.includes("metamask")) {
      return new Response(JSON.stringify(mockMetamaskStalelist), {
        status: 200,
        headers: { etag: "mm-etag-1" },
      })
    }
    if (url.includes("polkadot")) {
      return new Response(
        JSON.stringify({
          deny: ["badsite.com", "an.other-badsite.io", "polkadot-only-badsite.io"],
          allow: ["goodsite.com", "polkadot.js.org"],
        }),
        { status: 200, headers: { etag: "pd-etag-1" } }
      )
    }
    return new Response("", { status: 404 })
  })
}

function setHangingFetchResponses() {
  mockFetch.mockImplementation((_input, init) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true }
      )
    })
  })
}

setDefaultFetchResponses()

import { sessionStorage } from "../../../util/sessionStorageCompat"
import { EMPTY_PHISHING_EXCEPTIONS, phishingExceptionsStore } from "../store.phishingExceptions"
import {
  addException,
  dispose,
  getException,
  isPhishingSite,
  refreshPhishingLists,
  removeAllExceptions,
  removeException,
} from "./ParaverseProtector"

const trust = async (url: string, remember: boolean) => {
  const exception = await getException(url, "lists")
  return !!exception && addException(url, "lists", remember, exception)
}

// Explicitly trigger a refresh so both lists are loaded before assertions.
beforeAll(async () => {
  await refreshPhishingLists()
})

afterEach(async () => {
  setDefaultFetchResponses()
  await chrome.storage.session.clear()
})

it("Checks phishing sites", async () => {
  // in allow lists
  expect(await isPhishingSite("https://www.goodsite.com")).toBeFalsy()
  expect(await isPhishingSite("https://app.talisman.xyz")).toBeFalsy()
  // unlisted subdomain of domain in allow list
  expect(await isPhishingSite("https://fake.talisman.xyz")).toBeFalsy()
  // not listed at all
  expect(await isPhishingSite("https://something.else")).toBeFalsy()
  // in deny list
  expect(await isPhishingSite("https://badsite.com")).toBeTruthy()
  expect(await isPhishingSite("ws://badsite.com")).toBeTruthy()
  expect(await isPhishingSite("https://an.other-badsite.io")).toBeTruthy()
  // unlisted subdomain of domain with another subdomain in deny list
  expect(await isPhishingSite("https://safe.other-badsite.io")).toBeFalsy()
  // unlisted subdomain of domain in deny list
  expect(await isPhishingSite("https://not-in-list.badsite.com")).toBeTruthy()
  // path-specific deny list entry on a shared host
  expect(await isPhishingSite("https://sites.google.com/view/1incha")).toBeTruthy()
  expect(await isPhishingSite("https://sites.google.com/view/legit")).toBeFalsy()

  // not a url
  expect(await isPhishingSite("some garbage")).toBeFalsy()
})

it("Refreshes immediately before the first check when no valid MetaMask cache exists", async () => {
  dispose()
  mockBlobStores.clear()
  setDefaultFetchResponses()
  mockFetch.mockClear()

  expect(await isPhishingSite("https://badsite.com")).toBeTruthy()
  expect(
    mockFetch.mock.calls.some(([input]) => fetchInputToString(input).includes("metamask"))
  ).toBe(true)
})

it("Times out the first refresh and falls back to the bundled list", async () => {
  dispose()
  mockBlobStores.clear()
  setHangingFetchResponses()
  vi.useFakeTimers()

  try {
    const check = isPhishingSite("https://metamask-login.typedream.app")
    await vi.advanceTimersByTimeAsync(15_000)

    await expect(check).resolves.toBeTruthy()
  } finally {
    dispose()
    vi.useRealTimers()
  }
})

it("Does not re-arm refresh timers after dispose", async () => {
  dispose()
  mockBlobStores.clear()
  setHangingFetchResponses()
  vi.useFakeTimers()

  try {
    const check = isPhishingSite("https://something.else")
    await vi.advanceTimersByTimeAsync(0)

    dispose()

    await expect(check).resolves.toBeFalsy()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    dispose()
    vi.useRealTimers()
  }
})

it("Can add an exception to phishing sites", async () => {
  const badsite = "https://badsite.com"
  expect(await isPhishingSite(badsite)).toBeTruthy()
  await trust(badsite, false)
  expect(await isPhishingSite(badsite)).toBeFalsy()
})

it("Keeps exceptions across a service worker restart", async () => {
  const badsite = "https://badsite.com"
  const blockedPath = "https://sites.google.com/view/1incha"
  await trust(badsite, false)
  await trust(blockedPath, false)

  dispose()

  expect(await isPhishingSite(badsite)).toBeFalsy()
  expect(await isPhishingSite(blockedPath)).toBeFalsy()
  expect(await isPhishingSite("https://sites.google.com/view/other-phish")).toBeTruthy()
})

it("Scopes path-specific exceptions to the exact URL without query or fragment", async () => {
  dispose()
  mockBlobStores.clear()
  setDefaultFetchResponses()

  const blockedPath = "https://sites.google.com/view/1incha?ref=from-link#section"
  expect(await isPhishingSite(blockedPath)).toBeTruthy()

  await trust(blockedPath, false)

  expect(await isPhishingSite("https://sites.google.com/view/1incha?ref=another-link")).toBeFalsy()
  expect(await isPhishingSite("https://sites.google.com/view/other-phish")).toBeTruthy()
})

it.each([
  ["MetaMask config", "metamask", { broken: true }, "https://sites.google.com/view/other-phish"],
  ["Polkadot list", "polkadot", "not-an-object", "https://polkadot-only-badsite.io"],
])(
  "Keeps the last valid %s when a refresh returns a malformed one",
  async (_, source, body, phishingSite) => {
    mockFetch.mockImplementation(async (input) =>
      fetchInputToString(input).includes(source)
        ? new Response(JSON.stringify(body), { status: 200, headers: { etag: "bad-etag" } })
        : new Response(null, { status: 304 })
    )
    await refreshPhishingLists()
    expect(await isPhishingSite(phishingSite)).toBeTruthy()
    expect(await isPhishingSite("https://something.else")).toBeFalsy()
  }
)

afterAll(() => {
  dispose()
  vi.restoreAllMocks()
})

it("Keeps the current list when a refresh serves a malformed path entry", async () => {
  const listedPath = "https://sites.google.com/view/other-phish"
  expect(await isPhishingSite(listedPath)).toBeTruthy()

  mockFetch.mockImplementation(async (input) =>
    fetchInputToString(input).includes("metamask")
      ? new Response(
          JSON.stringify({
            data: { ...mockMetamaskStalelist.data, blocklistPaths: [42] },
          }),
          { status: 200, headers: { etag: "mm-etag-malformed" } }
        )
      : new Response(null, { status: 304 })
  )
  await refreshPhishingLists()

  expect(await isPhishingSite(listedPath)).toBeTruthy()
})

describe("remembered exceptions", () => {
  const site = "https://an.other-badsite.io"
  const blockedPath = "https://sites.google.com/view/other-phish"

  const restartBrowser = async () => {
    dispose()
    await chrome.storage.session.clear()
  }

  afterEach(async () => {
    await phishingExceptionsStore.replace(EMPTY_PHISHING_EXCEPTIONS)
    dispose()
  })

  it("survive a browser restart", async () => {
    await trust(site, true)
    await trust(`${blockedPath}?ref=link#section`, true)

    await restartBrowser()

    expect(await isPhishingSite(site)).toBe(false)
    expect(await isPhishingSite(blockedPath)).toBe(false)
    expect(await isPhishingSite("https://sites.google.com/view/1incha")).toBe(true)
  })

  it("are not kept across a browser restart unless remembered", async () => {
    await trust(site, false)
    expect(await isPhishingSite(site)).toBe(false)

    await restartBrowser()

    expect(await isPhishingSite(site)).toBe(true)
  })

  it("flag the site again as soon as they are removed, session exception included", async () => {
    await trust(site, false)
    await trust(site, true)

    await removeException({ host: "an.other-badsite.io" })

    expect(await isPhishingSite(site)).toBe(true)
    dispose()
    expect(await isPhishingSite(site)).toBe(true)
  })

  it("are all removed at once, keeping session exceptions that were never remembered", async () => {
    const sessionOnly = "https://badsite.com"
    await trust(site, true)
    await trust(`${blockedPath}?ref=link#section`, true)
    await trust(sessionOnly, false)

    await removeAllExceptions()

    expect(await phishingExceptionsStore.get()).toEqual(EMPTY_PHISHING_EXCEPTIONS)
    expect(await isPhishingSite(site)).toBe(true)
    expect(await isPhishingSite(blockedPath)).toBe(true)
    expect(await isPhishingSite(sessionOnly)).toBe(false)
  })

  it("are all kept when removing them all fails, so a retry removes them", async () => {
    await trust(site, true)
    vi.spyOn(sessionStorage, "set").mockRejectedValueOnce(new Error("session write failed"))

    await expect(removeAllExceptions()).rejects.toThrow("session write failed")
    expect(await phishingExceptionsStore.get()).toEqual({
      hosts: ["an.other-badsite.io"],
      urls: [],
    })

    await removeAllExceptions()
    await restartBrowser()
    expect(await isPhishingSite(site)).toBe(true)
  })

  it("keep a site the user trusts again while they are all being removed", async () => {
    await trust(site, true)
    const exception = await getException(site, "lists")

    await Promise.all([
      removeAllExceptions(),
      exception && addException(site, "lists", true, exception),
    ])

    expect(await phishingExceptionsStore.get()).toEqual({
      hosts: ["an.other-badsite.io"],
      urls: [],
    })
  })

  it("leave the site flagged when trusting it fails to save, even after a later trust", async () => {
    vi.spyOn(sessionStorage, "set").mockRejectedValueOnce(new Error("session write failed"))
    await expect(trust(site, false)).rejects.toThrow("session write failed")

    await trust("https://badsite.com", false)

    expect(await isPhishingSite(site)).toBe(true)
    await restartBrowser()
    expect(await isPhishingSite(site)).toBe(true)
  })

  it("are remembered without depending on session storage", async () => {
    const sessionWrite = vi
      .spyOn(sessionStorage, "set")
      .mockRejectedValue(new Error("session write failed"))
    onTestFinished(() => sessionWrite.mockRestore())

    expect(await trust(site, true)).toBe(true)

    expect(await isPhishingSite(site)).toBe(false)
    await restartBrowser()
    expect(await isPhishingSite(site)).toBe(false)
  })

  it("never widen to the host when the lists drop the page while the user decides", async () => {
    const confirmed = await getException(blockedPath, "lists")
    onTestFinished(async () => {
      setDefaultFetchResponses()
      await refreshPhishingLists()
    })
    mockFetch.mockImplementation(async (input) =>
      fetchInputToString(input).includes("metamask")
        ? Response.json(
            {
              data: {
                ...mockMetamaskStalelist.data,
                blocklistPaths: ["sites.google.com/view/1incha"],
              },
            },
            { headers: { etag: "mm-etag-delisted" } }
          )
        : new Response(null, { status: 304 })
    )
    await refreshPhishingLists()

    expect(confirmed && (await addException(blockedPath, "lists", true, confirmed))).toBe(false)
    expect(await getException(blockedPath, "lists")).toBeNull()
    expect(await isPhishingSite("https://sites.google.com/view/1incha")).toBe(true)
    expect(await phishingExceptionsStore.get()).toEqual(EMPTY_PHISHING_EXCEPTIONS)
  })

  it("cover a whole host only when the lists or Blockaid flag it", async () => {
    expect(await getException("https://example.com/", "lists")).toBeNull()
    expect(await getException("https://example.com/", "blockaid")).toEqual({
      host: "example.com",
    })
    expect(await getException("file:///tmp/page.html", "blockaid")).toBeNull()
  })

  it("ignore malformed entries restored from a backup", async () => {
    await chrome.storage.local.set({
      phishingExceptions: { hosts: null, urls: ["not a url", 42, blockedPath] },
    })
    await restartBrowser()

    expect(await isPhishingSite(site)).toBe(true)
    expect(await isPhishingSite(blockedPath)).toBe(false)
    await removeAllExceptions()
    expect(await phishingExceptionsStore.get()).toEqual(EMPTY_PHISHING_EXCEPTIONS)
  })

  it("leave the site flagged when remembering it fails to save", async () => {
    vi.spyOn(phishingExceptionsStore, "mutate").mockRejectedValueOnce(
      new Error("local write failed")
    )

    await expect(trust(site, true)).rejects.toThrow("local write failed")

    expect(await isPhishingSite(site)).toBe(true)
  })

  it("save a path-level exception as its URL, which removes it", async () => {
    await trust(`${blockedPath}?ref=link#section`, true)

    const saved = await phishingExceptionsStore.get()
    expect(saved).toEqual({ hosts: [], urls: [blockedPath] })

    await removeException({ url: blockedPath })

    expect(await isPhishingSite(blockedPath)).toBe(true)
    expect(await phishingExceptionsStore.get()).toEqual(EMPTY_PHISHING_EXCEPTIONS)
  })

  it("are described before they are added, as the page URL or the host", async () => {
    expect(await getException(`${blockedPath}?ref=link#section`, "lists")).toEqual({
      url: blockedPath,
    })
    expect(await getException("https://badsite.com/some/page", "lists")).toEqual({
      host: "badsite.com",
    })
  })

  it("are refused when they would cover more than the user confirmed", async () => {
    const pageOfListedHost = "https://an.other-badsite.io/some/page"

    expect(await addException(pageOfListedHost, "lists", true, { url: pageOfListedHost })).toBe(
      false
    )

    expect(await isPhishingSite(pageOfListedHost)).toBe(true)
    expect(await phishingExceptionsStore.get()).toEqual(EMPTY_PHISHING_EXCEPTIONS)
  })

  it("never keep credentials embedded in a page URL", async () => {
    const withCredentials = blockedPath.replace("https://", "https://user:secret@")

    expect(await getException(withCredentials, "lists")).toEqual({ url: blockedPath })
    await trust(withCredentials, true)

    expect(await phishingExceptionsStore.get()).toEqual({ hosts: [], urls: [blockedPath] })
  })

  it("follow a removal saved while the protector runs", async () => {
    await trust(site, true)
    await restartBrowser()
    expect(await isPhishingSite(site)).toBe(false)

    await phishingExceptionsStore.replace(EMPTY_PHISHING_EXCEPTIONS)

    expect(await isPhishingSite(site)).toBe(true)
  })
})
