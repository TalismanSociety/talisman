import type { KeyringStorage } from "@talismn/keyring"
import { assert } from "@talismn/util"
import { afterAll, beforeAll, beforeEach, describe, expect, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import {
  extensionStores,
  type GettableStoreData,
  getLocalStorage,
  setLocalStorage,
} from "../../../handlers/stores"
import { keyringStore } from "../../keyring/store"

// the keyring KDF (PBKDF2, 100k iterations) runs for every secret and is tested in @talismn/crypto
vi.mock("@talismn/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@talismn/crypto")>()
  return {
    ...actual,
    pbkdf2: ((hash, entropy, salt, _iterations, length) =>
      actual.pbkdf2(hash, entropy, salt, 1, length)) satisfies typeof actual.pbkdf2,
  }
})

vi.setConfig({ testTimeout: 20_000 })

describe("App handler when password is not trimmed", () => {
  let extension: Extension
  let messageSender: ReturnType<typeof getMessageSenderFn>
  const mnemonic = "seed sock milk update focus rotate barely fade car face mechanic mercy"
  const password = "passw0rd " // has a space
  let initialStoreData: Partial<GettableStoreData> = {}
  let keyringBackupJson: KeyringStorage
  let mnemonicId: string

  async function createExtension(): Promise<Extension> {
    return new Extension(extensionStores)
  }

  afterAll(async () => {
    await chrome.storage.local.clear()
  })

  beforeAll(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    extension = await createExtension()
    const port = chrome.runtime.connect("talismanTest")
    messageSender = getMessageSenderFn(extension, port)

    await messageSender("pri(app.onboardCreatePassword)", {
      pass: password,
      passConfirm: password,
    })

    await messageSender("pri(accounts.add.derive)", [
      {
        type: "new-mnemonic",
        mnemonic: mnemonic,
        mnemonicName: "Test Mnemonic",
        derivationPath: "",
        name: "Test Polkadot Account",
        curve: "sr25519",
        confirmed: false,
      },
    ])

    mnemonicId = (await keyringStore.getExistingMnemonicId(mnemonic)) as string

    initialStoreData = await getLocalStorage()

    keyringBackupJson = await keyringStore.backup(
      await extensionStores.password.transformPassword(password),
      password
    )
  })

  beforeEach(async () => {
    const { password: passwordStoreData, settings } = initialStoreData
    await setLocalStorage({ password: passwordStoreData, settings })
    await extensionStores.password.clearPassword("manual")

    await keyringStore.restore(
      keyringBackupJson,
      password,
      await extensionStores.password.transformPassword(password)
    )

    await messageSender("pri(app.authenticate)", {
      pass: password,
    })
  })

  test("can not login with password with spaces when isTrimmed is set to false", async () => {
    const { isHashed, isTrimmed } = await extensionStores.password.get()
    expect(isTrimmed).toBe(false)
    expect(isHashed).toBe(true)
    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")

    expect(await extensionStores.password.getPassword()).toBe(
      await extensionStores.password.getHashedPassword(password)
    )

    // logout then log in again
    await messageSender("pri(app.lock)", null)
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")

    const loginExtraSpaces = await messageSender("pri(app.authenticate)", {
      pass: `  ${password}  `,
    })
    expect(loginExtraSpaces).toBe("incorrect")
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
  })

  test("cannot change password if mnemonic is not confirmed", async () => {
    const newPw = "noSpaces"
    const changePasswordAttempt = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw: password,
      newPw,
      newPwConfirm: newPw,
    })

    expect(changePasswordAttempt).toBe(false)
  })

  test("can change password to one without spaces (not trimmed)", async () => {
    expect(await extensionStores.password.get("isTrimmed")).toBe(false)
    // mnemonic store needs to have confirmed === true or password cannot be changed
    await keyringStore.updateMnemonic(mnemonicId, { confirmed: true })

    const newPw = "noSpaces"
    const changePassword = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw: password,
      newPw,
      newPwConfirm: newPw,
    })

    expect(changePassword).toBe(true)
    expect(await extensionStores.password.get("isTrimmed")).toBe(false)

    const hashedPw = await extensionStores.password.getHashedPassword(newPw)

    expect(hashedPw).toEqual(await extensionStores.password.transformPassword(newPw))
    // should now be able to unlock a keypair with the plain text pw
    const accounts = await keyringStore.getAccounts()
    const account = accounts.find(({ name }) => name === "Test Polkadot Account")
    assert(account, "No account")

    const secretKey = await keyringStore.getAccountSecretKey(account.address, hashedPw)
    expect(secretKey).toBeTruthy()

    expect(await keyringStore.getMnemonicText(mnemonicId, hashedPw)).toEqual(mnemonic)
  })

  test("can change password to one with spaces (not trimmed)", async () => {
    expect(await extensionStores.password.get("isTrimmed")).toBe(false)
    await keyringStore.updateMnemonic(mnemonicId, { confirmed: true })

    const newPw = " Spaces "
    const changePassword = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw: password,
      newPw,
      newPwConfirm: newPw,
    })

    expect(changePassword).toBe(true)
    expect(await extensionStores.password.get("isTrimmed")).toBe(false)
    expect(await extensionStores.password.get("isHashed")).toBe(true)

    const hashedPw = await extensionStores.password.getHashedPassword(newPw)
    expect(hashedPw).toEqual(await extensionStores.password.transformPassword(newPw))
    // should now be able to unlock a keypair with the plain text pw
    const accounts = await keyringStore.getAccounts()
    const account = accounts.find(({ name }) => name === "Test Polkadot Account")
    assert(account, "No account")

    const exported = await keyringStore.getAccountSecretKey(account.address, hashedPw)
    expect(exported).toBeTruthy()

    expect(await keyringStore.getMnemonicText(mnemonicId, hashedPw)).toEqual(mnemonic)
  })
})

describe("App handler when password is trimmed", () => {
  let extension: Extension
  let messageSender: ReturnType<typeof getMessageSenderFn>
  const mnemonic = "seed sock milk update focus rotate barely fade car face mechanic mercy"
  const password = "passw0rd " // has a space
  let initialStoreData: Partial<GettableStoreData> = {}
  let keyringBackupJson: KeyringStorage
  let mnemonicId: string

  async function createExtension(): Promise<Extension> {
    return new Extension(extensionStores)
  }

  afterAll(async () => {
    await chrome.storage.local.clear()
  })

  beforeAll(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    extension = await createExtension()
    const port = chrome.runtime.connect("talismanTest")
    messageSender = getMessageSenderFn(extension, port)

    await messageSender("pri(app.onboardCreatePassword)", {
      pass: password.trim(),
      passConfirm: password.trim(),
    })

    await extensionStores.password.set({ isTrimmed: true })

    await messageSender("pri(accounts.add.derive)", [
      {
        type: "new-mnemonic",
        mnemonic: mnemonic,
        mnemonicName: "Test Mnemonic",
        derivationPath: "",
        name: "Test Polkadot Account",
        curve: "sr25519",
        confirmed: false,
      },
    ])

    mnemonicId = (await keyringStore.getExistingMnemonicId(mnemonic)) as string

    await extensionStores.app.setOnboarded()

    initialStoreData = await getLocalStorage()

    keyringBackupJson = await keyringStore.backup(
      await extensionStores.password.transformPassword(password),
      password
    )
  })

  beforeEach(async () => {
    const { password: passwordStoreData, settings } = initialStoreData
    await setLocalStorage({ password: passwordStoreData, settings })
    await extensionStores.password.clearPassword("manual")

    await keyringStore.restore(
      keyringBackupJson,
      password,
      await extensionStores.password.transformPassword(password)
    )

    await messageSender("pri(app.authenticate)", {
      pass: password,
    })
  })

  test("can login with password with spaces when isTrimmed is set to true", async () => {
    expect(await extensionStores.password.get("isTrimmed")).toBe(true)
    // logout then log in again
    await messageSender("pri(app.lock)", null)
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")

    const login = await messageSender("pri(app.authenticate)", {
      pass: password,
    })
    expect(login).toBe("unlocked")
    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")
  })

  test("can login with password with additional spaces when isTrimmed is set to true", async () => {
    expect(await extensionStores.password.get("isTrimmed")).toBe(true)
    // logout then log in again
    await messageSender("pri(app.lock)", null)
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")

    const loginExtraSpaces = await messageSender("pri(app.authenticate)", {
      pass: `  ${password}  `,
    })
    expect(loginExtraSpaces).toBe("unlocked")
    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")
  })

  test("can change password to one without spaces (trimmed)", async () => {
    expect(await extensionStores.password.get("isTrimmed")).toBe(true)
    // mnemonic store needs to have confirmed === true
    await keyringStore.updateMnemonic(mnemonicId, { confirmed: true })

    const newPw = "noSpaces"
    const changePassword = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw: password,
      newPw,
      newPwConfirm: newPw,
    })

    expect(changePassword).toBe(true)
    expect(await extensionStores.password.get("isTrimmed")).toBe(false)

    const hashedPw = await extensionStores.password.getHashedPassword(newPw)
    expect(hashedPw).toEqual(await extensionStores.password.transformPassword(newPw))
    // should now be able to unlock a keypair with the plain text pw
    const accounts = await keyringStore.getAccounts()
    const account = accounts.find(({ name }) => name === "Test Polkadot Account")
    assert(account, "No account")

    const secretKey = await keyringStore.getAccountSecretKey(account.address, hashedPw)
    expect(secretKey).toBeTruthy()

    expect(await keyringStore.getMnemonicText(mnemonicId, hashedPw)).toEqual(mnemonic)
  })

  test("can change password to one with spaces (trimmed)", async () => {
    expect(await extensionStores.password.get("isTrimmed")).toBe(true)
    await keyringStore.updateMnemonic(mnemonicId, { confirmed: true })

    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")

    const newPw = " Spaces "
    const changePassword = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw: password,
      newPw,
      newPwConfirm: newPw,
    })

    expect(changePassword).toBe(true)
    expect(await extensionStores.password.get("isTrimmed")).toBe(false)

    const hashedPw = await extensionStores.password.getHashedPassword(newPw)
    expect(hashedPw).toEqual(await extensionStores.password.transformPassword(newPw))
    // should now be able to unlock a keypair with the plain text pw
    const accounts = await keyringStore.getAccounts()
    const account = accounts.find(({ name }) => name === "Test Polkadot Account")
    assert(account, "No account")

    const secretKey = await keyringStore.getAccountSecretKey(account.address, hashedPw)
    expect(secretKey).toBeTruthy()

    expect(await keyringStore.getMnemonicText(mnemonicId, hashedPw)).toEqual(mnemonic)
  })
})

describe("App handler when the password store write fails during a password change", () => {
  let messageSender: ReturnType<typeof getMessageSenderFn>
  const currentPw = "first-passw0rd"
  const newPw = "second-passw0rd"

  afterAll(async () => {
    await chrome.storage.local.clear()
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

    await keyringStore.addAccountExternal({
      type: "watch-only",
      name: "Watched Account",
      address: "5HGjWAeFDfFCWPsjFQdVV2Msvz2XtMktvgocEZcCj68kUMaw",
      isPortfolio: true,
    })
  })

  test("leaves a wallet without secrets able to change its password and add a recovery phrase", async () => {
    const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
    const storeItems = setLocalStorageItems.getMockImplementation()
    assert(storeItems, "chrome.storage.local.set has no implementation")
    setLocalStorageItems.mockImplementation((items, callback) =>
      "password" in items
        ? Promise.reject(new Error("storage write failed"))
        : storeItems(items, callback)
    )

    const failedChange = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw,
      newPw,
      newPwConfirm: newPw,
    })
    setLocalStorageItems.mockImplementation(storeItems)
    expect(failedChange).toBe(false)

    const retriedChange = await messageSender("pri(app.changePassword.subscribe)", {
      currentPw,
      newPw,
      newPwConfirm: newPw,
    })
    expect(retriedChange).toBe(true)

    await expect(
      keyringStore.addMnemonic({
        name: "Test Mnemonic",
        mnemonic: "seed sock milk update focus rotate barely fade car face mechanic mercy",
        confirmed: true,
      })
    ).resolves.toBeTruthy()
  })
})
