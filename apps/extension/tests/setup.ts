import { format } from "node:util"

import { cloneDeep } from "lodash-es"
import { afterEach, beforeEach, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { OfflineWebSocket } from "./OfflineWebSocket"

globalThis.WebSocket = OfflineWebSocket

// jsdom has no Web Animations API; Headless UI transitions only ask which animations are running
Element.prototype.getAnimations ??= () => []

function createMockEvent<Listener extends (...args: never[]) => unknown>() {
  const listeners = new Set<Listener>()
  return {
    addListener: (listener: Listener) => {
      listeners.add(listener)
    },
    removeListener: (listener: Listener) => {
      listeners.delete(listener)
    },
    hasListener: (listener: Listener) => listeners.has(listener),
    hasListeners: () => listeners.size > 0,
    dispatch: (...args: Parameters<Listener>) => {
      for (const listener of listeners) listener(...args)
    },
  } as chrome.events.Event<Listener> & { dispatch: (...args: Parameters<Listener>) => void }
}

function createMockPort(name = ""): chrome.runtime.Port {
  const onDisconnect = createMockEvent<(port: chrome.runtime.Port) => void>()
  const port: chrome.runtime.Port = {
    name,
    disconnect: vi.fn(() => onDisconnect.dispatch(port)),
    postMessage: vi.fn(),
    onDisconnect,
    onMessage: createMockEvent<(message: unknown, port: chrome.runtime.Port) => void>(),
  }
  return port
}

Object.assign(fakeBrowser.runtime, {
  connect: vi.fn((extensionIdOrInfo?: string | chrome.runtime.ConnectInfo) =>
    createMockPort(
      typeof extensionIdOrInfo === "string" ? extensionIdOrInfo : extensionIdOrInfo?.name
    )
  ),
  onConnect: createMockEvent(),
  sendMessage: vi.fn(async () => undefined),
  setUninstallURL: vi.fn(async () => undefined),
})
Object.assign(fakeBrowser.windows, { create: vi.fn(async () => undefined) })
for (const area of [fakeBrowser.storage.local, fakeBrowser.storage.session]) {
  Object.assign(area, {
    get: vi.fn(area.get),
    set: vi.fn(area.set),
    remove: vi.fn(area.remove),
    clear: vi.fn(area.clear),
  })
}
Object.assign(globalThis, { chrome: fakeBrowser, browser: fakeBrowser })

process.env.VERSION = process.env.npm_package_version ?? "0.0.0"

// Somehow not available in jsdom
globalThis.structuredClone = cloneDeep

// A test that logs an error or a warning fails, so noise is fixed where it starts
const consoleNoise: string[] = []
for (const method of ["error", "warn"] as const) {
  // biome-ignore lint/suspicious/noConsole: records what tests log so afterEach can fail on it
  const original = console[method]
  console[method] = (...args: unknown[]) => {
    const message = format(...args)
    // bigint-buffer fails to load its native binding and falls back to pure JavaScript
    if (message.includes("bigint: Failed to load bindings")) return
    consoleNoise.push(`console.${method}: ${message}`)
    original(...args)
  }
}
beforeEach(() => {
  consoleNoise.length = 0
})
afterEach(() => {
  if (consoleNoise.length) throw new Error(consoleNoise.splice(0).join("\n"))
})
