/**
 * Adapted from `PhishingDetector` in @metamask/phishing-controller 18.3.2.
 *
 * MIT License
 *
 * Copyright (c) 2018 MetaMask
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { distance } from "fastest-levenshtein"

export type MetaMaskPhishingList = {
  allowlist: string[]
  blocklist: string[]
  blocklistPaths: string[]
  fuzzylist: string[]
  tolerance: number
  version: number
}

export type PhishingCheck = { result: boolean; match?: string }

export type PhishingDetector = (url: string) => PhishingCheck

type ReversedLabels = string[]
type PathNode = Map<string, PathNode>

const IPFS_CID =
  /Qm[1-9A-HJ-NP-Za-km-z]{44,}|b[A-Za-z2-7]{58,}|B[A-Z2-7]{58,}|z[1-9A-HJ-NP-Za-km-z]{48,}|F[0-9A-F]{50,}/u

const toReversedLabels = (domain: string): ReversedLabels => domain.split(".").reverse()

const toDomain = (labels: ReversedLabels) => labels.slice().reverse().join(".")

const withoutTld = (labels: ReversedLabels) => labels.slice(1).reverse().join(".")

const parseDomainList = (list: unknown[]) =>
  list.filter((entry): entry is string => typeof entry === "string").map(toReversedLabels)

const isSameOrSubdomain = (host: ReversedLabels, domain: ReversedLabels) =>
  domain.length <= host.length && domain.every((label, index) => host[index] === label)

function parseHostAndPath(url: string): { hostname: string; segments: string[] } | null {
  try {
    const { hostname, pathname } = new URL(url.startsWith("http") ? url : `https://${url}`)
    const segments = pathname
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment))

    return hostname && segments.length ? { hostname: hostname.toLowerCase(), segments } : null
  } catch {
    return null
  }
}

const isTerminal = (node: PathNode) => node.size === 0

function childOf(node: PathNode, key: string): PathNode {
  const existing = node.get(key)
  if (existing) return existing

  const child: PathNode = new Map()
  node.set(key, child)
  return child
}

function buildPathTrie(paths: unknown[]): PathNode {
  const root: PathNode = new Map()

  for (const path of paths) {
    const parsed = typeof path === "string" ? parseHostAndPath(path) : null
    if (!parsed) continue

    let node = childOf(root, parsed.hostname)
    for (const [index, segment] of parsed.segments.entries()) {
      if (index === parsed.segments.length - 1) {
        node.set(segment, new Map())
        break
      }

      const existing = node.get(segment)
      if (existing && isTerminal(existing)) break
      node = existing ?? childOf(node, segment)
    }
  }

  return root
}

function matchBlockedPath(url: string, trie: PathNode): string | undefined {
  const parsed = parseHostAndPath(url)
  if (!parsed) return undefined

  let node = trie.get(parsed.hostname)
  let matched = `${parsed.hostname}/`
  for (const segment of parsed.segments) {
    node = node?.get(segment)
    if (!node) return undefined
    if (isTerminal(node)) return matched + segment
    matched += `${segment}/`
  }

  return undefined
}

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

export function createPhishingDetector(list: MetaMaskPhishingList): PhishingDetector {
  const allowlist = parseDomainList(list.allowlist)
  const blocklist = parseDomainList(list.blocklist)
  const blockedCids = new Set(blocklist.filter((labels) => labels.length === 1).map(([cid]) => cid))
  const fuzzyTargets = parseDomainList(list.fuzzylist).map((labels) => ({
    domain: toDomain(labels),
    withoutTld: withoutTld(labels),
  }))
  const blockedPaths = buildPathTrie(list.blocklistPaths)
  const { tolerance } = list

  return (url) => {
    const cid = url.match(IPFS_CID)?.[0]
    if (cid && blockedCids.has(cid)) return { result: true, match: cid }

    const hostname = hostnameOf(url)
    if (hostname === null) return { result: false }

    const host = toReversedLabels(hostname.replace(/\.$/, ""))

    const blockedPath = matchBlockedPath(url, blockedPaths)
    if (blockedPath) return { result: true, match: blockedPath }

    const allowed = allowlist.find((domain) => isSameOrSubdomain(host, domain))
    if (allowed) return { result: false, match: toDomain(allowed) }

    const blocked = blocklist.find((domain) => isSameOrSubdomain(host, domain))
    if (blocked) return { result: true, match: toDomain(blocked) }

    if (tolerance > 0) {
      const hostWithoutTld = withoutTld(host).replace(/^www\./u, "")
      const lookalike = fuzzyTargets.find(
        (target) => distance(hostWithoutTld, target.withoutTld) <= tolerance
      )
      if (lookalike) return { result: true, match: lookalike.domain }
    }

    return { result: false }
  }
}
