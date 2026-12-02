import { createPhishingDetector, type MetaMaskPhishingList } from "./phishingDetector"

const BLOCKED_CID = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG"

const list: MetaMaskPhishingList = {
  allowlist: ["safe.evil.com", "metamask.io"],
  blocklist: ["evil.com", BLOCKED_CID],
  blocklistPaths: ["sites.google.com/view/scam", "storage.googleapis.com/bucket/drainer/kit"],
  fuzzylist: ["metamask.io"],
  tolerance: 2,
  version: 2,
}

const isPhishing = createPhishingDetector(list)

describe("createPhishingDetector", () => {
  it("flags a listed domain and its subdomains", () => {
    expect(isPhishing("https://evil.com/")).toEqual({ result: true, match: "evil.com" })
    expect(isPhishing("https://login.evil.com./x")).toEqual({ result: true, match: "evil.com" })
    expect(isPhishing("https://notevil.com/").result).toBe(false)
  })

  it("lets an allowed subdomain of a listed domain through", () => {
    expect(isPhishing("https://safe.evil.com/")).toEqual({ result: false, match: "safe.evil.com" })
  })

  it("flags listed paths and everything below them, not their parents or siblings", () => {
    expect(isPhishing("https://sites.google.com/view/scam/claim?x=1")).toEqual({
      result: true,
      match: "sites.google.com/view/scam",
    })
    expect(isPhishing("https://sites.google.com/view").result).toBe(false)
    expect(isPhishing("https://sites.google.com/view/other").result).toBe(false)
    expect(isPhishing("https://storage.googleapis.com/bucket/drainer").result).toBe(false)
  })

  it("does not treat object prototype names in a path as listed paths", () => {
    expect(isPhishing("https://sites.google.com/__proto__").result).toBe(false)
    expect(isPhishing("https://sites.google.com/constructor").result).toBe(false)
  })

  it("flags lookalikes of a fuzzy-listed domain within the tolerance, on any TLD", () => {
    expect(isPhishing("https://rnetamask.io/")).toEqual({ result: true, match: "metamask.io" })
    expect(isPhishing("https://www.metamaskk.xyz/")).toEqual({ result: true, match: "metamask.io" })
    expect(isPhishing("https://metamaskwallet.io/").result).toBe(false)
  })

  it("skips lookalike matching when the tolerance is zero", () => {
    const strict = createPhishingDetector({ ...list, tolerance: 0 })
    expect(strict("https://rnetamask.io/").result).toBe(false)
  })

  it("flags a listed IPFS CID on any gateway", () => {
    expect(isPhishing(`https://ipfs.io/ipfs/${BLOCKED_CID}`)).toEqual({
      result: true,
      match: BLOCKED_CID,
    })
  })

  it("passes anything that is not a URL", () => {
    expect(isPhishing("not a url")).toEqual({ result: false })
  })
})
