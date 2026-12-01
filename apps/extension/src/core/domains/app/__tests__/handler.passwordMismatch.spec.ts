import { base64 } from "@talismn/crypto"
import type { KeyringStorage } from "@talismn/keyring"
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores, type GettableStoreData, getLocalStorage } from "../../../handlers/stores"
import { keyringStore } from "../../keyring/store"
import { withSecretKey } from "../../keyring/withSecretKey"
import { getHashedPassword, type LockFact } from "../store.password"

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

const enrolRequest = {
  credentialId: "Y3JlZGVudGlhbElk",
  prfSalt: base64.encode(new Uint8Array(32).fill(7)),
  prfOutput: base64.encode(new Uint8Array(32).fill(1)),
}

const isLoggedIn = () => extensionStores.password.isLoggedIn.value === "TRUE"

describe("App handler when the unlock record and the keyring disagree", () => {
  let messageSender: ReturnType<typeof getMessageSenderFn>
  let initialStoreData: Partial<GettableStoreData> = {}
  let initialKeyring: KeyringStorage
  let unlocks: LockFact[] = []

  const authenticate = (pass: string, openWithoutKeys?: boolean) =>
    messageSender("pri(app.authenticate)", { pass, openWithoutKeys })

  afterAll(async () => {
    await chrome.storage.local.clear()
  })

  beforeAll(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    const extension = new Extension(extensionStores)
    messageSender = getMessageSenderFn(extension, chrome.runtime.connect("talismanTest"))
    extensionStores.password.lockFacts$.subscribe((fact) => {
      if (fact.type === "unlocked") unlocks.push(fact)
    })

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
    initialStoreData = await getLocalStorage()
    initialKeyring = (await chrome.storage.local.get("keyring")).keyring
  })

  beforeEach(async () => {
    await extensionStores.password.set(initialStoreData.password ?? {})
    await extensionStores.quickUnlock.unenroll()
    await extensionStores.password.clearPassword("manual")
    await keyringStore.restore(
      initialKeyring,
      await extensionStores.password.transformPassword(unlockPassword),
      await extensionStores.password.transformPassword(unlockPassword)
    )
    unlocks = []
  })

  describe("after an interrupted password change: keyring under B, unlock record under A", () => {
    const moveKeyring = async (from: string, to: string) =>
      keyringStore.changePassword(
        await extensionStores.password.transformPassword(from),
        await extensionStores.password.transformPassword(to)
      )

    const enrolBeforeTheKeyringMovedToB = async () => {
      await moveKeyring(keyringPassword, unlockPassword)
      await authenticate(unlockPassword)
      await messageSender("pri(app.quickUnlock.enroll)", enrolRequest)
      await messageSender("pri(app.lock)", null)
      await moveKeyring(unlockPassword, keyringPassword)
    }

    beforeEach(async () => {
      await moveKeyring(unlockPassword, keyringPassword)
    })

    test("the unlock record's password does not start a session that cannot sign", async () => {
      expect(await authenticate(unlockPassword)).toBe("keyring_mismatch")
      expect(isLoggedIn()).toBe(false)
    })

    test("the keyring's password repairs the unlock record and unlocks", async () => {
      expect(await authenticate(keyringPassword)).toBe("unlocked")
      expect(unlocks).toEqual([
        {
          type: "unlocked",
          how: { method: "password", legacyPassword: false, keyringPassword: "repaired" },
        },
      ])
      expect((await signWithFirstAccount()).val).toBe("signed")

      await messageSender("pri(app.lock)", null)
      expect(await authenticate(keyringPassword)).toBe("unlocked")
      expect(unlocks.at(-1)).toMatchObject({ how: { keyringPassword: "matched" } })

      await messageSender("pri(app.lock)", null)
      expect(await authenticate(unlockPassword)).toBe("incorrect")
    })

    test("the repair drops the quick unlock enrolment, made under the old password", async () => {
      await enrolBeforeTheKeyringMovedToB()

      await authenticate(keyringPassword)

      expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
    })

    test("the user can open the wallet anyway, and signing then fails without locking it", async () => {
      expect(await authenticate(unlockPassword, true)).toBe("unlocked")
      expect(unlocks.at(-1)).toMatchObject({ how: { keyringPassword: "mismatched" } })

      const signed = await signWithFirstAccount()
      expect(String(signed.val)).toContain("couldn't unlock this account for signing")
      expect(isLoggedIn()).toBe(true)
    })

    test("quick unlock cannot be turned on in a session that cannot sign", async () => {
      await authenticate(unlockPassword, true)

      await expect(messageSender("pri(app.quickUnlock.enroll)", enrolRequest)).rejects.toThrow(
        "To turn on Quick Unlock"
      )
      expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
    })

    test("quick unlock drops an enrolment whose password does not open the keyring", async () => {
      await enrolBeforeTheKeyringMovedToB()

      expect(
        await messageSender("pri(app.quickUnlock.authenticate)", {
          prfOutput: enrolRequest.prfOutput,
        })
      ).toBe("unenrolled")
      expect(isLoggedIn()).toBe(false)
      expect(await messageSender("pri(app.quickUnlock.getCredentialInfo)", null)).toBeNull()
    })

    test("any other password is incorrect", async () => {
      expect(await authenticate("password C")).toBe("incorrect")
      expect(isLoggedIn()).toBe(false)
    })
  })

  describe("after the old reset flow: keyring under B with a salt that is gone", () => {
    beforeEach(async () => {
      const lostSalt = "salt-thrown-away-by-the-reset"
      expect(lostSalt).not.toBe(await extensionStores.password.get("salt"))
      await keyringStore.changePassword(
        await extensionStores.password.transformPassword(unlockPassword),
        (await getHashedPassword(keyringPassword, lostSalt)).unwrap()
      )
    })

    test("no password opens the keyring", async () => {
      expect(await authenticate(keyringPassword)).toBe("incorrect")
      expect(await authenticate(unlockPassword)).toBe("keyring_mismatch")
      expect(isLoggedIn()).toBe(false)
    })
  })

  test("both records under the same password unlock as before", async () => {
    expect(await authenticate(unlockPassword)).toBe("unlocked")
    expect(unlocks.at(-1)).toMatchObject({ how: { keyringPassword: "matched" } })
    expect((await signWithFirstAccount()).val).toBe("signed")
  })

  test("a keyring with no secrets is not checked", async () => {
    await keyringStore.reset()
    await keyringStore.addAccountExternal({
      type: "watch-only",
      address: "5FA9nQDVg267DEd8m1ZypXLBnvN7SFxYwV7ndqSYGiN9TTpu",
      name: "Watched",
      isPortfolio: true,
    })

    expect(await authenticate(unlockPassword)).toBe("unlocked")
    expect(unlocks.at(-1)).toMatchObject({ how: { keyringPassword: "no_keys" } })
  })
})
