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
const passwordStore = extensionStores.password

const storedKeyring = async () => {
  const { keyring } = await chrome.storage.local.get("keyring")
  return Keyring.load(keyring as KeyringStorage)
}

const accountAddress = async () => {
  const account = (await keyringStore.getAccounts()).find(({ name }) => name === accountName)
  assert(account, "No account")
  return account.address
}

const storedWalletOpensWith = async (plaintextPw: string) =>
  (await storedKeyring()).verifyPassword(await passwordStore.transformPassword(plaintextPw))

describe("App handler password change", () => {
  let messageSender: ReturnType<typeof getMessageSenderFn>
  let currentPw = "first-passw0rd"

  const changePassword = (newPw: string) =>
    messageSender("pri(app.changePassword.subscribe)", {
      currentPw,
      newPw,
      newPwConfirm: newPw,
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

  const onboardWithAccount = async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()
    currentPw = "first-passw0rd"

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
  }

  describe("with a hashed password", () => {
    beforeAll(onboardWithAccount)

    test("unlocks and decrypts accounts with the new password once it is saved", async () => {
      const newPw = "second-passw0rd"
      const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
      const callsBefore = setLocalStorageItems.mock.calls.length
      expect(await changePassword(newPw)).toBe(true)
      currentPw = newPw

      const passwordWrites = setLocalStorageItems.mock.calls
        .slice(callsBefore)
        .map(([items]) => Object.keys(items).sort())
        .filter((keys) => keys.includes("keyring") || keys.includes("password"))
      expect(passwordWrites).toEqual([["keyring", "password"]])

      await messageSender("pri(app.lock)", null)
      expect(await messageSender("pri(app.authenticate)", { pass: newPw })).toBe("unlocked")

      const hashedNewPw = await passwordStore.transformPassword(newPw)
      expect(await passwordStore.getPassword()).toBe(hashedNewPw)
      expect(
        await keyringStore.getAccountSecretKey(await accountAddress(), hashedNewPw)
      ).toBeTruthy()
      expect(
        await (await storedKeyring()).getAccountSecretKey(await accountAddress(), hashedNewPw)
      ).toBeTruthy()
    })

    test("keeps the current password when the browser dies before the save", async () => {
      const previousPw = currentPw
      const hashedCurrentPw = await passwordStore.transformPassword(currentPw)
      const address = await accountAddress()

      const restartBrowser = await changePasswordUntilBrowserDeath("third-passw0rd", 0)
      try {
        expect(await storedWalletOpensWith(previousPw)).toBe(true)
        expect(await storedWalletOpensWith("third-passw0rd")).toBe(false)
        expect(
          await (await storedKeyring()).getAccountSecretKey(address, hashedCurrentPw)
        ).toBeTruthy()
        expect(await keyringStore.getAccountSecretKey(address, hashedCurrentPw)).toBeTruthy()
      } finally {
        await restartBrowser()
      }
    })

    test("saves the new password when the browser dies right after the first write", async () => {
      const previousPw = currentPw
      const restartBrowser = await changePasswordUntilBrowserDeath("fourth-passw0rd", 1)
      try {
        expect(await storedWalletOpensWith("fourth-passw0rd")).toBe(true)
        expect(await storedWalletOpensWith(previousPw)).toBe(false)
      } finally {
        await restartBrowser()
      }
    })
  })

  describe("with a password of a version before hashing", () => {
    beforeAll(async () => {
      await onboardWithAccount()

      const hashedPw = await passwordStore.transformPassword(currentPw)
      await keyringStore.restore(
        await keyringStore.backup(hashedPw, currentPw),
        currentPw,
        currentPw
      )
      await passwordStore.replace({ isTrimmed: true, isHashed: false })
      await passwordStore.setPassword(currentPw, "password_change")
    })

    test("saves the new salt with the keyring when the browser dies right after the first write", async () => {
      expect(await storedWalletOpensWith(currentPw)).toBe(true)

      const restartBrowser = await changePasswordUntilBrowserDeath("fifth-passw0rd", 1)
      try {
        expect(await passwordStore.get("isHashed")).toBe(true)
        expect(await storedWalletOpensWith("fifth-passw0rd")).toBe(true)
      } finally {
        await restartBrowser()
      }
    })
  })
})
