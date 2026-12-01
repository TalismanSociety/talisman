import { encrypt } from "@metamask/browser-passworder"
import { encryptPjsKeystore } from "@talismn/crypto"
import { Keyring, type KeyringStorage } from "@talismn/keyring"
import { assert } from "@talismn/util"
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores } from "../../../handlers/stores"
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
const SALT = "salt-13"

const passwordStore = extensionStores.password
const messageSender = getMessageSenderFn(
  new Extension(extensionStores),
  chrome.runtime.connect("talismanTest")
)

const unlock = (pass: string) => messageSender("pri(app.authenticate)", { pass })
const lock = () => messageSender("pri(app.lock)", null)
const isUnlocked = () => passwordStore.isLoggedIn.value === "TRUE"

const storedKeyring = async () => {
  const { keyring } = await chrome.storage.local.get("keyring")
  return keyring ? Keyring.load(keyring as KeyringStorage) : Keyring.create()
}

const signWithFirstAccount = async () => {
  const [account] = await keyringStore.getAccounts()
  return withSecretKey(account.address, () => "signed")
}

/**
 * A wallet as an earlier version left it: the unlock record (secret/check) under one password,
 * and the keyring's accounts under another, or under none.
 */
const seedWallet = async ({
  unlockRecordPassword,
  keyringPassword,
}: {
  unlockRecordPassword?: string
  keyringPassword?: string
}) => {
  await lock()
  await chrome.storage.local.clear()
  await extensionStores.app.set({ onboarded: "TRUE" })
  await passwordStore.replace({ isTrimmed: false, isHashed: true, salt: SALT })

  if (unlockRecordPassword) {
    const secret = crypto.randomUUID()
    const check = await encrypt(await passwordStore.transformPassword(unlockRecordPassword), {
      secret,
    })
    await passwordStore.set({ secret, check } as object)
  }

  if (!keyringPassword) return keyringStore.reset()

  const hashedPw = await passwordStore.transformPassword(keyringPassword)
  const keyring = Keyring.create()
  await keyring.addMnemonic({ name: "Test Mnemonic", mnemonic, confirmed: true }, hashedPw)
  await keyring.addAccountDerive(
    {
      type: "existing-mnemonic",
      mnemonicId: keyring.getMnemonics()[0].id,
      derivationPath: "",
      name: "Test Account",
      curve: "sr25519",
    },
    hashedPw
  )
  await keyringStore.restore(keyring.toJson(), hashedPw, hashedPw)
}

describe("unlocking when the unlock record and the keyring disagree", () => {
  beforeEach(() =>
    seedWallet({ unlockRecordPassword: "password A", keyringPassword: "password B" })
  )

  test("the unlock record's password doesn't open the wallet", async () => {
    expect(await unlock("password A")).toBe("keyring_mismatch")
    expect(isUnlocked()).toBe(false)
  })

  test("the keyring's password opens the wallet, and its accounts can sign", async () => {
    expect(await unlock("password B")).toBe("unlocked")
    expect((await signWithFirstAccount()).ok).toBe(true)
  })

  test("once the keyring's password opened the wallet, the other password is just wrong", async () => {
    await unlock("password B")
    await lock()

    expect(await unlock("password A")).toBe("incorrect")
  })
})

describe("onboarding", () => {
  beforeEach(async () => {
    await lock()
    await chrome.storage.local.clear()
    await keyringStore.reset()
  })

  test("saves the password in the keyring, even before any account exists", async () => {
    await messageSender("pri(app.onboardCreatePassword)", {
      pass: "password A",
      passConfirm: "password A",
    })

    const keyring = await storedKeyring()
    expect(keyring.hasPassword()).toBe(true)
    expect(await keyring.verifyPassword(await passwordStore.transformPassword("password A"))).toBe(
      true
    )
  })
})

describe("first unlock of a wallet whose keyring holds no keys", () => {
  beforeEach(() => seedWallet({ unlockRecordPassword: "password A" }))

  test("moves the unlock record's password into the keyring", async () => {
    expect(await unlock("password A")).toBe("unlocked")

    const keyring = await storedKeyring()
    expect(await keyring.verifyPassword(await passwordStore.transformPassword("password A"))).toBe(
      true
    )
  })

  test("refuses a wrong password and leaves the wallet as it was", async () => {
    expect(await unlock("password B")).toBe("incorrect")

    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await unlock("password A")).toBe("unlocked")
  })
})

describe("first unlock when the keyring's storage write fails", () => {
  beforeEach(() => seedWallet({ unlockRecordPassword: "password A" }))

  test("keeps the unlock record, so the next unlock still works", async () => {
    const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
    const storeItems = setLocalStorageItems.getMockImplementation()
    assert(storeItems, "chrome.storage.local.set has no implementation")
    setLocalStorageItems.mockImplementation((items, callback) =>
      "keyring" in items
        ? Promise.reject(new Error("storage write failed"))
        : storeItems(items, callback)
    )
    try {
      expect(await unlock("password A")).toBe("incorrect")
    } finally {
      setLocalStorageItems.mockImplementation(storeItems)
    }

    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await passwordStore.get("secret")).toBeDefined()
    expect(await unlock("password A")).toBe("unlocked")
  })
})

describe("first unlock of a wallet older than v1.19", () => {
  const PKCS8_HEADER = [48, 83, 2, 1, 1, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32]
  const PKCS8_DIVIDER = [161, 35, 3, 33, 0]
  let legacyAccount: Record<string, unknown>

  beforeAll(() => {
    const pkcs8 = Uint8Array.from([
      ...PKCS8_HEADER,
      ...crypto.getRandomValues(new Uint8Array(64)),
      ...PKCS8_DIVIDER,
      ...crypto.getRandomValues(new Uint8Array(32)),
    ])
    legacyAccount = {
      address: "5HGjWAeFDfFCWPsjFQdVV2Msvz2XtMktvgocEZcCj68kUMaw",
      ...encryptPjsKeystore(pkcs8, ["pkcs8", "sr25519"], "password A"),
      meta: { name: "Legacy Account", origin: "ROOT" },
    }
  })

  beforeEach(async () => {
    await seedWallet({})
    await passwordStore.replace({ isTrimmed: true, isHashed: false })
    await chrome.storage.local.set({ "account:0x01": legacyAccount })
  })

  test("moves the password that opens its account keystore into the keyring", async () => {
    expect(await unlock("password A")).toBe("unlocked")

    expect(await (await storedKeyring()).verifyPassword("password A")).toBe(true)
  })

  test("refuses a password that doesn't open its account keystore", async () => {
    expect(await unlock("password B")).toBe("incorrect")

    expect((await storedKeyring()).hasPassword()).toBe(false)
  })
})

describe("first unlock of a wallet that stores nothing to check the password against", () => {
  beforeEach(() => seedWallet({}))

  test("makes the typed password the wallet's", async () => {
    expect(await unlock("password A")).toBe("unlocked")
    await lock()

    expect(await unlock("password B")).toBe("incorrect")
    expect(await unlock("password A")).toBe("unlocked")
  })

  test("refuses any password before onboarding", async () => {
    await extensionStores.app.set({ onboarded: "FALSE" })

    expect(await unlock("password A")).toBe("incorrect")
    expect((await storedKeyring()).hasPassword()).toBe(false)
  })
})
