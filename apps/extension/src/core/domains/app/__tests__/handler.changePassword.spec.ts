import { Keyring, type KeyringStorage } from "@talismn/keyring"
import { assert } from "@talismn/util"
import { beforeAll, describe, expect, test, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores } from "../../../handlers/stores"
import { keyringStore } from "../../keyring/store"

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
const accountName = "Test Polkadot Account"

const storedKeyring = async () => {
  const { keyring } = await chrome.storage.local.get("keyring")
  return Keyring.load(keyring as KeyringStorage)
}

const accountAddress = async () => {
  const account = (await keyringStore.getAccounts()).find(({ name }) => name === accountName)
  assert(account, "No account")
  return account.address
}

const passwordStoreUnlocksWith = (hashedPw: string) =>
  extensionStores.password.checkHashedPassword(hashedPw).then(
    () => true,
    () => false
  )

describe("App handler password change", () => {
  let messageSender: ReturnType<typeof getMessageSenderFn>
  let currentPw = "first-passw0rd"

  const changePassword = (newPw: string) =>
    messageSender("pri(app.changePassword.subscribe)", {
      currentPw,
      newPw,
      newPwConfirm: newPw,
    })

  beforeAll(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    messageSender = getMessageSenderFn(
      new Extension(extensionStores),
      chrome.runtime.connect("talismanTest")
    )

    await messageSender("pri(app.onboardCreatePassword)", {
      pass: currentPw,
      passConfirm: currentPw,
    })

    await messageSender("pri(accounts.add.derive)", [
      {
        type: "new-mnemonic",
        mnemonic,
        mnemonicName: "Test Mnemonic",
        derivationPath: "",
        name: accountName,
        curve: "sr25519",
        confirmed: true,
      },
    ])
  })

  test("unlocks and decrypts accounts with the new password once it is saved", async () => {
    const newPw = "second-passw0rd"
    expect(await changePassword(newPw)).toBe(true)
    currentPw = newPw

    await messageSender("pri(app.lock)", null)
    expect(await messageSender("pri(app.authenticate)", { pass: newPw })).toBe(true)

    const hashedNewPw = await extensionStores.password.transformPassword(newPw)
    expect(await extensionStores.password.getPassword()).toBe(hashedNewPw)
    expect(await keyringStore.getAccountSecretKey(await accountAddress(), hashedNewPw)).toBeTruthy()
    expect(
      await (await storedKeyring()).getAccountSecretKey(await accountAddress(), hashedNewPw)
    ).toBeTruthy()
  })

  const changePasswordUntilBrowserDeath = async (newPw: string, survivingWrites: number) => {
    const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
    const storeItems = setLocalStorageItems.getMockImplementation()
    assert(storeItems, "chrome.storage.local.set has no implementation")

    const lostWrites: Array<(error: Error) => void> = []
    let writes = 0
    let browserDied: () => void = () => {}
    const browserDeath = new Promise<void>((resolve) => {
      browserDied = resolve
    })
    setLocalStorageItems.mockImplementation((items, callback) => {
      if (!("keyring" in items) && !("password" in items)) return storeItems(items, callback)
      writes++
      if (writes === survivingWrites) browserDied()
      if (writes <= survivingWrites) return storeItems(items, callback)
      browserDied()
      return new Promise((_, reject) => lostWrites.push(reject))
    })

    const change = changePassword(newPw)
    await browserDeath

    return async () => {
      setLocalStorageItems.mockImplementation(storeItems)
      for (const lose of lostWrites) lose(new Error("Browser died"))
      if (await change) currentPw = newPw
    }
  }

  const storedSecretsAccept = async (hashedPw: string) => ({
    unlock: await passwordStoreUnlocksWith(hashedPw),
    keyring: await (await storedKeyring()).verifyPassword(hashedPw),
  })

  test("keeps the current password everywhere when the browser dies before the save", async () => {
    const hashedCurrentPw = await extensionStores.password.transformPassword(currentPw)
    const address = await accountAddress()

    const restartBrowser = await changePasswordUntilBrowserDeath("third-passw0rd", 0)
    try {
      expect(await storedSecretsAccept(hashedCurrentPw)).toEqual({ unlock: true, keyring: true })
      expect(
        await (await storedKeyring()).getAccountSecretKey(address, hashedCurrentPw)
      ).toBeTruthy()
      expect(await keyringStore.getAccountSecretKey(address, hashedCurrentPw)).toBeTruthy()
    } finally {
      await restartBrowser()
    }
  })

  test("saves the new password everywhere when the browser dies right after the first write", async () => {
    const newPw = "fourth-passw0rd"
    const hashedCurrentPw = await extensionStores.password.transformPassword(currentPw)
    const hashedNewPw = await extensionStores.password.getHashedPassword(newPw)

    const restartBrowser = await changePasswordUntilBrowserDeath(newPw, 1)
    try {
      expect(await storedSecretsAccept(hashedNewPw)).toEqual({ unlock: true, keyring: true })
      expect(await storedSecretsAccept(hashedCurrentPw)).toEqual({ unlock: false, keyring: false })
    } finally {
      await restartBrowser()
    }
  })
})
