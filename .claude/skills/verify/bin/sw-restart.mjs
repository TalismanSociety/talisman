#!/usr/bin/env node
import { chromium } from "@playwright/test"
import { cdpPort } from "./cdp-port.mjs"

const EXTENSION = "chrome-extension://akcdepjilgckjbngkhjghfnmnnkdnmno"
const waitSeconds = Number(process.argv[2] ?? 20)
if (!Number.isFinite(waitSeconds) || waitSeconds <= 0) {
  process.stderr.write("usage: sw-restart.mjs [seconds to wait for a new worker, default 20]\n")
  process.exit(2)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => undefined)])

const port = cdpPort()
const browser = await chromium.connectOverCDP(`http://localhost:${port}`).catch(() => {
  process.stderr.write(`no browser answers CDP on :${port}\n`)
  process.exit(1)
})
const context = browser.contexts()[0]

const startedAt = async () => {
  const worker = context.serviceWorkers().find((w) => w.url().startsWith(EXTENSION))
  return worker
    ? within(
        worker.evaluate(() => performance.timeOrigin).catch(() => undefined),
        2000
      )
    : undefined
}

const restart = async () => {
  const before = await startedAt()
  if (!before)
    throw new Error("no extension service worker: open an extension page to wake it, then retry")

  const page = await context.newPage()
  try {
    const session = await context.newCDPSession(page)
    const versions = new Map()
    const stopped = new Set()
    session.on("ServiceWorker.workerVersionUpdated", ({ versions: updated }) => {
      for (const version of updated) {
        if (!version.scriptURL.startsWith(EXTENSION)) continue
        versions.set(version.versionId, version)
        if (version.runningStatus === "stopped") stopped.add(version.versionId)
      }
    })
    await session.send("ServiceWorker.enable")
    const running = async () => {
      for (const deadline = Date.now() + 2000; Date.now() < deadline; await sleep(100)) {
        const version = [...versions.values()].find((v) => v.runningStatus === "running")
        if (version) return version
      }
      throw new Error("CDP lists no running extension service worker")
    }
    const { versionId } = await running()
    await session.send("ServiceWorker.stopWorker", { versionId })

    for (
      const deadline = Date.now() + waitSeconds * 1000;
      Date.now() < deadline;
      await sleep(500)
    ) {
      const after = await startedAt()
      if (after && after !== before) return { before, after }
    }
    throw new Error(
      stopped.has(versionId)
        ? `stopped, and nothing restarted it within ${waitSeconds} s: an open extension page or a dapp request wakes it`
        : `the worker did not stop within ${waitSeconds} s`
    )
  } finally {
    await page.close().catch(() => {})
  }
}

try {
  process.stdout.write(`${JSON.stringify(await restart())}\n`)
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
} finally {
  await browser.close()
}
