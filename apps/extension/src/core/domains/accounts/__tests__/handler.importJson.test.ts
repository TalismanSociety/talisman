import { beforeEach, describe, expect, it, vi } from "vitest"

import type { ExtensionStore } from "../../../handlers/stores"
import type { Port } from "../../../types/base"
import type { PjsKeyringPairJson } from "../../../types/pjsInterop"
import AccountsHandler from "../handler"

const keyring = vi.hoisted(() => ({
  addAccountKeypairMulti: vi.fn(async (options: { curve: string }[]) =>
    options.map((_, i) => ({ address: `address-${i}` }))
  ),
}))

vi.mock("../../keyring/store", () => ({ keyringStore: keyring }))
vi.mock("../../keyring/getSecretKeyFromPjsJson", () => ({
  getSecretKeyFromPjsJson: () => new Uint8Array(32),
}))

const handler = new AccountsHandler({
  password: { getPassword: async () => "password" },
} as unknown as ExtensionStore)
const port = {} as Port

const keystore = (curve: string) =>
  ({
    address: "5Fake",
    encoded: "",
    encoding: { content: ["pkcs8", curve], type: ["scrypt", "xsalsa20-poly1305"], version: "3" },
    meta: { name: curve },
  }) as PjsKeyringPairJson

const importJson = (curves: string[]) =>
  handler.handle("1", "pri(accounts.create.json)", { unlockedPairs: curves.map(keystore) }, port)

describe("AccountsHandler JSON import", () => {
  beforeEach(() => vi.clearAllMocks())

  it("imports the account types a JSON keystore can hold", async () => {
    await expect(importJson(["sr25519", "ed25519", "ecdsa", "ethereum"])).resolves.toHaveLength(4)
  })

  it.each(["bittensor-falcon512", "bittensor-mldsa65-rotating", "solana", "bitcoin-ecdsa"])(
    "refuses a keystore that claims a %s account, and imports none of the file",
    async (curve) => {
      await expect(importJson(["sr25519", curve])).rejects.toThrow("JSON files cannot import")
      expect(keyring.addAccountKeypairMulti).not.toHaveBeenCalled()
    }
  )
})
