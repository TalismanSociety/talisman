#!/usr/bin/env node
import { chromium } from "@playwright/test"
import { cdpPort } from "./cdp-port.mjs"

const EXTENSION = "chrome-extension://akcdepjilgckjbngkhjghfnmnnkdnmno"
const waitSeconds = Number(process.argv[2] ?? 20)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const port = cdpPort()
const browser = await chromium.connectOverCDP(`http://localhost:${port}`).catch(() => {
  process.stderr.write(`no browser answers CDP on :${port}\n`)
  process.exit(1)
})
const context = browser.contexts()[0]
const fail = async (message) => {
  process.stderr.write(`${message}\n`)
  await browser.close()
  process.exit(1)
}

const startedAt = async () => {
  const worker = context.serviceWorkers().find((w) => w.url().startsWith(EXTENSION))
  return worker?.evaluate(() => performance.timeOrigin).catch(() => undefined)
}

const before = await startedAt()
if (!before)
  await fail("no extension service worker: open an extension page to wake it, then retry")

const page = await context.newPage()
const session = await context.newCDPSession(page)
const versions = new Map()
session.on("ServiceWorker.workerVersionUpdated", ({ versions: updated }) => {
  for (const version of updated)
    if (version.scriptURL.startsWith(EXTENSION)) versions.set(version.versionId, version)
})
await session.send("ServiceWorker.enable")
for (let i = 0; i < 20 && ![...versions.values()].some((v) => v.runningStatus === "running"); i++)
  await sleep(100)
const running = [...versions.values()].find((v) => v.runningStatus === "running")
if (!running) await fail("CDP lists no running extension service worker")

await session.send("ServiceWorker.stopWorker", { versionId: running.versionId })
for (let i = 0; i < 50 && versions.get(running.versionId).runningStatus !== "stopped"; i++)
  await sleep(100)
await page.close()

let after
for (let i = 0; i < waitSeconds * 2; i++) {
  after = await startedAt()
  if (after && after !== before) break
  after = undefined
  await sleep(500)
}
process.stdout.write(`${JSON.stringify({ before, after: after ?? null })}\n`)
await browser.close()
if (!after)
  await fail(
    `stopped, and nothing restarted it within ${waitSeconds} s: an open extension page or a dapp request wakes it`
  )
