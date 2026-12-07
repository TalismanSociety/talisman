import { encrypt } from "@metamask/browser-passworder"
import { base64 } from "@talismn/crypto"
import type { KeyringStorage } from "@talismn/keyring"
import { assert } from "@talismn/util"
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores, type GettableStoreData, getLocalStorage } from "../../../handlers/stores"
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

const randomPrfOutput = () => base64.encode(crypto.getRandomValues(new Uint8Array(32)))

const unlockRecordFor = async (hashedPw: string) => {
  const secret = crypto.randomUUID()
  return { secret, check: await encrypt(hashedPw, { secret }) }
}

const enrollRequest = (prfOutput: string) => ({
  credentialId: "Y3JlZGVudGlhbElk",
  prfSalt: base64.encode(new Uint8Array(32).fill(7)),
  prfOutput,
})

describe("App handler quick unlock", () => {
  let extension: Extension
  let messageSender: ReturnType<typeof getMessageSenderFn>
  const mnemonic = "seed sock milk update focus rotate barely fade car face mechanic mercy"
  const password = "passw0rd"
  let initialStoreData: Partial<GettableStoreData> = {}
  let keyringBackupJson: KeyringStorage
  let mnemonicId: string

  afterAll(async () => {
    await chrome.storage.local.clear()
  })

  beforeAll(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    extension = new Extension(extensionStores)
    messageSender = getMessageSenderFn(extension, chrome.runtime.connect("talismanTest"))

    await messageSender("pri(app.onboardCreatePassword)", {
      pass: password,
      passConfirm: password,
    })

    await messageSender("pri(accounts.add.derive)", [
      {
        type: "new-mnemonic",
        mnemonic,
        mnemonicName: "Test Mnemonic",
        derivationPath: "",
        name: "Test Polkadot Account",
        curve: "sr25519",
        confirmed: false,
      },
    ])

    mnemonicId = (await keyringStore.getExistingMnemonicId(mnemonic)) as string
    initialStoreData = await getLocalStorage()
    const hashedPw = await extensionStores.password.transformPassword(password)
    keyringBackupJson = await keyringStore.backup(hashedPw, hashedPw)
  })

  beforeEach(async () => {
    assert(initialStoreData.password, "No password store data")
    await extensionStores.password.replace(initialStoreData.password)
    const hashedPw = await extensionStores.password.transformPassword(password)
    await keyringStore.restore(keyringBackupJson, hashedPw, hashedPw)
    await extensionStores.quickUnlock.unenroll()
    await extensionStores.password.clearPassword("manual")
    await messageSender("pri(app.authenticate)", { pass: password })
  })

  test("cannot enroll while logged out", async () => {
    await messageSender("pri(app.lock)", null)

    await expect(
      messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))
    ).rejects.toThrow("Must be logged in to enable quick unlock")

    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
  })

  test("unlocks the wallet with the enrolled PRF output", async () => {
    const prfOutput = randomPrfOutput()
    expect(await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(prfOutput))).toBe(true)

    await messageSender("pri(app.lock)", null)
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")

    expect(await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput })).toBe("success")
    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")
    expect(await extensionStores.password.getPassword()).toBe(
      await extensionStores.password.getHashedPassword(password)
    )
  })

  test("only exposes the public part of the enrollment", async () => {
    const request = enrollRequest(randomPrfOutput())
    await messageSender("pri(app.quickUnlock.enroll)", request)

    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toEqual({
      credentialId: request.credentialId,
      prfSalt: request.prfSalt,
    })
  })

  test("stays locked and clears the enrollment on a wrong PRF output", async () => {
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))
    await messageSender("pri(app.lock)", null)

    expect(
      await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput: randomPrfOutput() })
    ).toBe("unenrolled")

    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
  })

  test("keeps the session and the enrollment when called while already unlocked", async () => {
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))

    expect(
      await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput: randomPrfOutput() })
    ).toBe("success")

    expect(extensionStores.password.isLoggedIn.value).toBe("TRUE")
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).not.toBeNull()
  })

  test("does not unlock when not enrolled", async () => {
    await messageSender("pri(app.lock)", null)

    expect(
      await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput: randomPrfOutput() })
    ).toBe("unenrolled")
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
  })

  test("unlocks with the keyring's password when an earlier unlock record holds another", async () => {
    const prfOutput = randomPrfOutput()
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(prfOutput))
    await messageSender("pri(app.lock)", null)
    await extensionStores.password.set(await unlockRecordFor("another hashed password"))

    expect(await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput })).toBe("success")
    expect(await extensionStores.password.get("secret")).toBeUndefined()
  })

  test("clears an enrollment whose password opens the earlier unlock record but not the keys", async () => {
    const recordOnlyPw = "another hashed password"
    await extensionStores.password.setPassword(recordOnlyPw, "password_change")
    const prfOutput = randomPrfOutput()
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(prfOutput))
    await messageSender("pri(app.lock)", null)
    await extensionStores.password.set(await unlockRecordFor(recordOnlyPw))

    expect(await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput })).toBe(
      "unenrolled"
    )
    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
  })

  test("keeps the enrollment when the keyring can't save the password, so a retry unlocks", async () => {
    const prfOutput = randomPrfOutput()
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(prfOutput))
    await messageSender("pri(app.lock)", null)
    const hashedPw = await extensionStores.password.transformPassword(password)
    await extensionStores.password.set(await unlockRecordFor(hashedPw))
    await keyringStore.reset()

    const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
    const storeItems = setLocalStorageItems.getMockImplementation()
    assert(storeItems, "chrome.storage.local.set has no implementation")
    setLocalStorageItems.mockImplementation((items, callback) =>
      "keyring" in items
        ? Promise.reject(new Error("storage write failed"))
        : storeItems(items, callback)
    )
    try {
      expect(await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput })).toBe("failed")
    } finally {
      setLocalStorageItems.mockImplementation(storeItems)
    }

    expect(extensionStores.password.isLoggedIn.value).toBe("FALSE")
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).not.toBeNull()
    expect(await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput })).toBe("success")
  })

  test("clears the enrollment when the password changes", async () => {
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))

    // mnemonic store needs to have confirmed === true or password cannot be changed
    await keyringStore.updateMnemonic(mnemonicId, { confirmed: true })
    const newPw = "newPassw0rd"
    expect(
      await messageSender("pri(app.changePassword.subscribe)", {
        currentPw: password,
        newPw,
        newPwConfirm: newPw,
      })
    ).toBe(true)

    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
  })

  test("unenroll clears the enrollment", async () => {
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))

    expect(await messageSender("pri(app.quickUnlock.unenroll)", null)).toBe(true)
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
  })

  test("cannot unenroll while logged out", async () => {
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))
    await messageSender("pri(app.lock)", null)

    await expect(messageSender("pri(app.quickUnlock.unenroll)", null)).rejects.toThrow(
      "Must be logged in to disable quick unlock"
    )
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).not.toBeNull()
  })
})
