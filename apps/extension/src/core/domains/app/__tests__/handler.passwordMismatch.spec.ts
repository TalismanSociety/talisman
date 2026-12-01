import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores, type GettableStoreData, getLocalStorage } from "../../../handlers/stores"
import { keyringStore } from "../../keyring/store"
import { withSecretKey } from "../../keyring/withSecretKey"

vi.mock("@talismn/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@talismn/crypto")>()
  return {
    ...actual,
    pbkdf2: ((hash, entropy, salt, _iterations, length) =>
      actual.pbkdf2(hash, entropy, salt, 1, length)) satisfies typeof actual.pbkdf2,
  }
})

vi.setConfig({ testTimeout: 20_000 })

const mnemonic = "seed sock milk update focus rotate barely fade car face mechanic mercy"
const unlockPassword = "password A"
const keyringPassword = "password B"

const signWithFirstAccount = async () => {
  const [account] = await keyringStore.getAccounts()
  return withSecretKey(account.address, () => "signed")
}

describe("App handler when the unlock record and the keyring disagree", () => {
  let messageSender: ReturnType<typeof getMessageSenderFn>
  let initialStoreData: Partial<GettableStoreData> = {}

  afterAll(async () => {
    await chrome.storage.local.clear()
  })

  beforeAll(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    const extension = new Extension(extensionStores)
    messageSender = getMessageSenderFn(extension, chrome.runtime.connect("talismanTest"))

    await messageSender("pri(app.onboardCreatePassword)", {
      pass: unlockPassword,
      passConfirm: unlockPassword,
    })
    await messageSender("pri(accounts.add.derive)", [
      {
        type: "new-mnemonic",
        mnemonic,
        mnemonicName: "Test Mnemonic",
        derivationPath: "",
        name: "Test Polkadot Account",
        curve: "sr25519",
        confirmed: true,
      },
    ])

    // the keyring is re-encrypted under B, the unlock record is left under A
    await keyringStore.changePassword(
      await extensionStores.password.transformPassword(unlockPassword),
      await extensionStores.password.transformPassword(keyringPassword)
    )

    initialStoreData = await getLocalStorage()
  })

  beforeEach(async () => {
    await extensionStores.password.set(initialStoreData.password ?? {})
    await extensionStores.password.clearPassword("manual")
  })

  test("unlocking with the unlock record's password starts a session that cannot sign", async () => {
    expect(await messageSender("pri(app.authenticate)", { pass: unlockPassword })).toBe(true)
    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")

    const signed = await signWithFirstAccount()
    expect(signed.ok).toBe(false)
    expect(String(signed.val)).toContain("Failed to decrypt data")
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
  })

  test("unlocking with the keyring's password is refused", async () => {
    expect(await messageSender("pri(app.authenticate)", { pass: keyringPassword })).toBe(false)
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
  })
})
