import { base64 } from "@talismn/crypto"
import type { KeyringStorage } from "@talismn/keyring"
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
  let initialKeyring: KeyringStorage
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
    initialKeyring = (await chrome.storage.local.get("keyring")).keyring
  })

  beforeEach(async () => {
    await extensionStores.password.set(initialStoreData.password ?? {})
    const hashedPassword = await extensionStores.password.transformPassword(password)
    await keyringStore.restore(initialKeyring, hashedPassword, hashedPassword)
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

  test("cannot enroll without an auth secret", async () => {
    // legacy accounts only get their auth secret on their next login
    await extensionStores.password.set({ secret: undefined, check: undefined })

    await expect(
      messageSender("pri(app.quickUnlock.enroll)", enrollRequest(randomPrfOutput()))
    ).rejects.toThrow("Please log in again before enabling quick unlock")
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

  test("keeps the enrollment when the auth secret is missing", async () => {
    const prfOutput = randomPrfOutput()
    await messageSender("pri(app.quickUnlock.enroll)", enrollRequest(prfOutput))
    await messageSender("pri(app.lock)", null)

    // the next password login sets the auth secret back up, so this enrollment isn't dead
    await extensionStores.password.set({ secret: undefined, check: undefined })

    expect(await messageSender("pri(app.quickUnlock.authenticate)", { prfOutput })).toBe("failed")
    expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).not.toBeNull()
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
