import { encrypt } from "@metamask/browser-passworder"
import { Keyring, type KeyringStorage } from "@talismn/keyring"
import { beforeEach, describe, expect, test, vi } from "vitest"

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
