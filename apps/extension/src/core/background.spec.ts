import { beforeEach, expect, it, vi } from "vitest"

const { startCleanup, runner } = vi.hoisted(() => ({
  startCleanup: vi.fn(),
  runner: { status: "complete" },
}))

vi.mock("./domains/keyring/cleanupLegacyKeyring", () => ({
  cleanupLegacyKeyringOnEachUnlock: startCleanup,
}))
vi.mock("./libs/migrations", () => ({
  migrations: [],
  MigrationRunner: class {
    isComplete = Promise.resolve(true)
    status = { value: runner.status }
  },
}))

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  chrome.action ??= { setBadgeBackgroundColor: vi.fn() } as unknown as typeof chrome.action
  await chrome.storage.local.clear()
  await chrome.storage.session.clear()
})

it.each([
  ["complete", 1],
  ["error", 0],
])(
  "starts the legacy keyring cleanup after a migration pass that ends %s: %i time(s)",
  async (status, calls) => {
    runner.status = status
    const { passwordStore } = await import("./domains/app/store.password")
    await import("./background")
    await passwordStore.setPassword("hashed password", {
      method: "password",
      passwordCheck: "keyring",
    })

    const { walletReady } = await import("./libs/isWalletReady")
    await walletReady
    expect(startCleanup).toHaveBeenCalledTimes(calls)
  }
)
