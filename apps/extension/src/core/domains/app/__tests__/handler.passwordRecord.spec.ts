import { encrypt } from "@metamask/browser-passworder"
import { encryptPjsKeystore } from "@talismn/crypto"
import { Keyring, type KeyringStorage } from "@talismn/keyring"
import { assert } from "@talismn/util"
import { genSalt } from "bcryptjs"
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores } from "../../../handlers/stores"
import {
  PJS_KEYRING_MIGRATION,
  SINGLE_PHRASE_MIGRATION,
} from "../../../libs/migrations/appliedMigrations"
import { sessionStorage } from "../../../util/sessionStorageCompat"
import { keyringStore } from "../../keyring/store"
import { withSecretKey } from "../../keyring/withSecretKey"
import { encryptMnemonic } from "../../mnemonics/legacy/store.mnemonics"
import type { PasswordCheck } from "../walletPassword"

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
const otherMnemonic = "legal winner thank year wave sausage worth useful legal winner thank yellow"
const SALT = "salt-13"

const passwordStore = extensionStores.password
const messageSender = getMessageSenderFn(
  new Extension(extensionStores),
  chrome.runtime.connect("talismanTest")
)

const unlock = (pass: string) => messageSender("pri(app.authenticate)", { pass })
const lock = () => messageSender("pri(app.lock)", null)
const isUnlocked = () => passwordStore.isLoggedIn.value === "TRUE"

let lastUnlockCheck: PasswordCheck | undefined
passwordStore.lockFacts$.subscribe((fact) => {
  if (fact.type === "unlocked") lastUnlockCheck = fact.how.passwordCheck
})

const storedKeyring = async () => {
  const { keyring } = await chrome.storage.local.get("keyring")
  return keyring ? Keyring.load(keyring as KeyringStorage) : Keyring.create()
}

const failStorageWrites = async <T>(
  failsWrite: (items: Record<string, unknown>) => boolean,
  run: () => Promise<T>
) => {
  const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
  const storeItems = setLocalStorageItems.getMockImplementation()
  assert(storeItems, "chrome.storage.local.set has no implementation")
  setLocalStorageItems.mockImplementation((items, callback) =>
    failsWrite(items)
      ? Promise.reject(new Error("storage write failed"))
      : storeItems(items, callback)
  )
  try {
    return await run()
  } finally {
    setLocalStorageItems.mockImplementation(storeItems)
  }
}

const holdKeyringWrites = () => {
  const setLocalStorageItems = vi.mocked(chrome.storage.local.set)
  const storeItems = setLocalStorageItems.getMockImplementation()
  assert(storeItems, "chrome.storage.local.set has no implementation")
  const { promise: writeStarted, resolve: startWrite } = Promise.withResolvers<void>()
  const { promise: writeReleased, resolve: release } = Promise.withResolvers<void>()
  setLocalStorageItems.mockImplementation(async (items, callback) => {
    if ("keyring" in items) {
      startWrite()
      await writeReleased
    }
    return storeItems(items, callback)
  })
  return {
    writeStarted,
    release: () => {
      release()
      setLocalStorageItems.mockImplementation(storeItems)
    },
  }
}

const signWithFirstAccount = async () => {
  const [account] = await keyringStore.getAccounts()
  return withSecretKey(account.address, () => "signed")
}

const saveUnlockRecord = async (password: string) => {
  const secret = crypto.randomUUID()
  const check = await encrypt(await passwordStore.transformPassword(password), { secret })
  await passwordStore.set({ secret, check } as object)
}

const markMigrationsApplied = (...keys: string[]) =>
  chrome.storage.local.set({
    migrations: Object.fromEntries(keys.map((key) => [key, { appliedAt: Date.now() }])),
  })

const seedWallet = async ({
  unlockRecordPassword,
  keyringPassword,
}: {
  unlockRecordPassword?: string
  keyringPassword?: string
}) => {
  await lock()
  lastUnlockCheck = undefined
  await chrome.storage.local.clear()
  await extensionStores.app.set({ onboarded: "TRUE" })
  await passwordStore.replace({ isTrimmed: false, isHashed: true, salt: SALT })

  if (unlockRecordPassword) await saveUnlockRecord(unlockRecordPassword)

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
    expect(lastUnlockCheck).toBe("keyring_record_removed")
    expect((await signWithFirstAccount()).ok).toBe(true)
  })

  test("once the keyring's password opened the wallet, the other password is just wrong", async () => {
    await unlock("password B")
    await lock()

    expect(await unlock("password A")).toBe("incorrect")
  })
})

describe("first unlock when the earlier unlock record and the keyring share the password", () => {
  beforeEach(() =>
    seedWallet({ unlockRecordPassword: "password A", keyringPassword: "password A" })
  )

  test("refuses a typo as an incorrect password, and keeps the record", async () => {
    expect(await unlock("password a")).toBe("incorrect")
    expect(await passwordStore.get("secret")).toBeDefined()

    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("keyring_record_removed")
  })
})

describe("first unlock when the earlier unlock record can't be deleted", () => {
  beforeEach(() =>
    seedWallet({ unlockRecordPassword: "password A", keyringPassword: "password A" })
  )

  test("still opens the wallet, and deletes the record at a later unlock", async () => {
    const result = await failStorageWrites(
      (items) => "password" in items,
      () => unlock("password A")
    )

    expect(result).toBe("unlocked")
    expect(lastUnlockCheck).toBe("keyring")
    expect(await passwordStore.get("secret")).toBeDefined()

    await lock()
    expect(await unlock("password A")).toBe("unlocked")
    expect(await passwordStore.get("secret")).toBeUndefined()
    expect(await passwordStore.get("check")).toBeUndefined()
  })
})

describe("onboarding", () => {
  beforeEach(async () => {
    await lock()
    await chrome.storage.local.clear()
    await keyringStore.reset()
  })

  const createPassword = (pass: string) =>
    messageSender("pri(app.onboardCreatePassword)", { pass, passConfirm: pass })

  test("saves the password in the keyring, even before any account exists", async () => {
    await passwordStore.set({ secret: "earlier", check: "earlier" })
    expect(await createPassword("password A")).toBe(true)
    expect(await passwordStore.get("secret")).toBeUndefined()
    expect(await passwordStore.get("check")).toBeUndefined()

    const keyring = await storedKeyring()
    expect(keyring.hasPassword()).toBe(true)
    expect(await keyring.verifyPassword(await passwordStore.transformPassword("password A"))).toBe(
      true
    )
  })

  test.each(["password", "keyring"])(
    "accepts the same password again after the %s write failed",
    async (failedItem) => {
      vi.mocked(genSalt as (rounds?: number) => Promise<string>)
        .mockResolvedValueOnce("salt-first")
        .mockResolvedValueOnce("salt-retry")

      await expect(
        failStorageWrites(
          (items) => failedItem in items,
          () => createPassword("password A")
        )
      ).rejects.toThrow()
      expect(isUnlocked()).toBe(false)

      expect(await createPassword("password A")).toBe(true)
      expect(
        await (await storedKeyring()).verifyPassword(
          await passwordStore.transformPassword("password A")
        )
      ).toBe(true)
    }
  )

  test("accepts the same password again after the session failed to start", async () => {
    vi.mocked(genSalt as (rounds?: number) => Promise<string>)
      .mockResolvedValueOnce("salt-first")
      .mockResolvedValueOnce("salt-retry")
    vi.spyOn(sessionStorage, "set").mockRejectedValueOnce(new Error("session write failed"))

    await expect(createPassword("password A")).rejects.toThrow("session write failed")

    expect(await createPassword("password A")).toBe(true)
    expect(isUnlocked()).toBe(true)
  })
})

describe("onboarding an onboarded wallet", () => {
  beforeEach(() => seedWallet({ unlockRecordPassword: "password A" }))

  test("refuses a new password and keeps the unlock record", async () => {
    const record = await passwordStore.get()

    await expect(
      messageSender("pri(app.onboardCreatePassword)", {
        pass: "password B",
        passConfirm: "password B",
      })
    ).rejects.toThrow("The wallet already has a password")

    expect(await passwordStore.get()).toEqual(record)
    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await unlock("password A")).toBe("unlocked")
  })
})

describe("onboarding again", () => {
  beforeEach(async () => {
    await lock()
    await chrome.storage.local.clear()
    await keyringStore.reset()
  })

  const createPassword = (pass: string) =>
    messageSender("pri(app.onboardCreatePassword)", { pass, passConfirm: pass })

  test("refuses another password once the keyring saved the first one", async () => {
    vi.spyOn(sessionStorage, "set").mockRejectedValueOnce(new Error("session write failed"))
    await expect(createPassword("password A")).rejects.toThrow("session write failed")

    await expect(createPassword("password B")).rejects.toThrow("The keyring has another password")
    expect(
      await (await storedKeyring()).verifyPassword(
        await passwordStore.transformPassword("password A")
      )
    ).toBe(true)
  })

  test("keeps the password settings when the keyring has another password", async () => {
    const keyring = Keyring.create()
    await keyring.initializePassword("password A")
    await keyringStore.restore(keyring.toJson(), "password A", "password A")
    await passwordStore.replace({ isTrimmed: true, isHashed: false })

    await expect(createPassword("password B")).rejects.toThrow("The keyring has another password")

    expect(await passwordStore.get()).toMatchObject({ isTrimmed: true, isHashed: false })
    expect(await passwordStore.get("salt")).toBeUndefined()
  })

  test("saves one password when it is submitted twice at once", async () => {
    vi.mocked(genSalt as (rounds?: number) => Promise<string>)
      .mockResolvedValueOnce("salt-first")
      .mockResolvedValueOnce("salt-second")

    const results = await Promise.allSettled([
      createPassword("password A"),
      createPassword("password A"),
    ])

    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"])
    expect(
      await (await storedKeyring()).verifyPassword(
        await passwordStore.transformPassword("password A")
      )
    ).toBe(true)
  })
})

describe("password change", () => {
  beforeEach(async () => {
    await seedWallet({ keyringPassword: "password A" })
    await unlock("password A")
  })

  const changePassword = (currentPw: string, newPw: string) =>
    messageSender("pri(app.changePassword.subscribe)", { currentPw, newPw, newPwConfirm: newPw })

  test("deletes an earlier unlock record that an unlock couldn't delete", async () => {
    await seedWallet({ unlockRecordPassword: "password A", keyringPassword: "password A" })
    await failStorageWrites(
      (items) => "password" in items,
      () => unlock("password A")
    )
    expect(await passwordStore.get("secret")).toBeDefined()

    expect(await changePassword("password A", "password B")).toBe(true)
    expect(await passwordStore.get("secret")).toBeUndefined()
    expect(await passwordStore.get("check")).toBeUndefined()
  })

  test("keeps the keyring when the new password doesn't open the keyring it would save", async () => {
    const exportKeyring = Keyring.prototype.export
    vi.spyOn(Keyring.prototype, "export").mockImplementationOnce(async function (
      this: Keyring,
      password,
      jsonPassword
    ) {
      return {
        ...(await exportKeyring.call(this, password, jsonPassword)),
        mnemonics: this.toJson().mnemonics,
      }
    })

    expect(await changePassword("password A", "password B")).toBe(false)
    await lock()

    expect(await unlock("password B")).toBe("incorrect")
    expect(await unlock("password A")).toBe("unlocked")
    expect((await signWithFirstAccount()).ok).toBe(true)
  })

  test("locks the wallet when the new session fails to start, and the new password opens it", async () => {
    vi.spyOn(sessionStorage, "set").mockRejectedValueOnce(new Error("session write failed"))

    expect(await changePassword("password A", "password B")).toBe(false)
    expect(isUnlocked()).toBe(false)

    expect(await unlock("password A")).toBe("incorrect")
    expect(await unlock("password B")).toBe("unlocked")
  })

  test("an unlock started while the change saves waits for it, and keeps the new session", async () => {
    const keyringWrite = holdKeyringWrites()
    const change = changePassword("password A", "password B")
    await keyringWrite.writeStarted
    await lock()
    const oldPasswordUnlock = unlock("password A")
    keyringWrite.release()

    expect(await change).toBe(true)
    expect(await oldPasswordUnlock).toBe("unlocked")

    expect(await passwordStore.getPassword()).toBe(
      await passwordStore.transformPassword("password B")
    )
    expect((await signWithFirstAccount()).ok).toBe(true)
  })
})

describe("first unlock of a wallet whose keyring holds no keys", () => {
  beforeEach(() => seedWallet({ unlockRecordPassword: "password A" }))

  test("moves the unlock record's password into the keyring", async () => {
    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_moved")
    expect(await passwordStore.get("secret")).toBeUndefined()
    expect(await passwordStore.get("check")).toBeUndefined()

    const keyring = await storedKeyring()
    expect(await keyring.verifyPassword(await passwordStore.transformPassword("password A"))).toBe(
      true
    )
  })

  test("opens the wallet for two unlocks at once", async () => {
    expect(await Promise.all([unlock("password A"), unlock("password A")])).toEqual([
      "unlocked",
      "unlocked",
    ])
    expect(isUnlocked()).toBe(true)
  })

  test("refuses a wrong password and leaves the wallet as it was", async () => {
    expect(await unlock("password B")).toBe("incorrect")

    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await unlock("password A")).toBe("unlocked")
  })
})

describe("first unlock when the keyring's storage write fails", () => {
  beforeEach(() => seedWallet({ unlockRecordPassword: "password A" }))

  test("reports an error instead of a wrong password, and keeps the unlock record", async () => {
    expect(
      await failStorageWrites(
        (items) => "keyring" in items,
        () => unlock("password A")
      )
    ).toBe("error")

    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await passwordStore.get("secret")).toBeDefined()
    expect(await unlock("password A")).toBe("unlocked")
  })
})

describe("first unlock when the session can't be written or cleared", () => {
  beforeEach(() =>
    seedWallet({ unlockRecordPassword: "password A", keyringPassword: "password A" })
  )

  test("reports an error, stays locked, and the next unlock works", async () => {
    vi.spyOn(sessionStorage, "set").mockRejectedValueOnce(new Error("session write failed"))
    vi.spyOn(sessionStorage, "remove").mockRejectedValueOnce(new Error("session cleanup failed"))

    expect(await unlock("password A")).toBe("error")
    expect(isUnlocked()).toBe(false)

    expect(await unlock("password A")).toBe("unlocked")
  })
})

describe("first unlock when the record can't be deleted after the move", () => {
  beforeEach(() => seedWallet({ unlockRecordPassword: "password A" }))

  test("still opens the wallet, and deletes the record at a later unlock", async () => {
    expect(
      await failStorageWrites(
        (items) => "password" in items,
        () => unlock("password A")
      )
    ).toBe("unlocked")
    expect((await storedKeyring()).hasPassword()).toBe(true)
    expect(await passwordStore.get("secret")).toBeDefined()

    await lock()
    expect(await unlock("password A")).toBe("unlocked")
    expect(await passwordStore.get("secret")).toBeUndefined()
    expect(await passwordStore.get("check")).toBeUndefined()
  })
})

describe("first unlock of a wallet older than v1.19", { timeout: 60_000 }, () => {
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
  }, 60_000)

  beforeEach(async () => {
    await seedWallet({})
    await passwordStore.replace({ isTrimmed: true, isHashed: false })
    await chrome.storage.local.set({ "account:0x01": legacyAccount })
  })

  test("moves the password that opens its account keystore into the keyring", async () => {
    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("keystore_moved")

    expect(await (await storedKeyring()).verifyPassword("password A")).toBe(true)
  })

  test("checks the password against its root account's keystore, not another account's", async () => {
    const otherPkcs8 = Uint8Array.from([
      ...PKCS8_HEADER,
      ...crypto.getRandomValues(new Uint8Array(64)),
      ...PKCS8_DIVIDER,
      ...crypto.getRandomValues(new Uint8Array(32)),
    ])
    await chrome.storage.local.remove("account:0x01")
    await chrome.storage.local.set({
      "account:0x00": {
        address: "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty",
        ...encryptPjsKeystore(otherPkcs8, ["pkcs8", "sr25519"], "password B"),
        meta: { name: "Imported Account", origin: "SEED" },
      },
    })
    await chrome.storage.local.set({ "account:0x01": legacyAccount })

    expect(await unlock("password B")).toBe("incorrect")
    expect(await unlock("password A")).toBe("unlocked")
  })

  test("without a root account, checks the first account whose keystore is encrypted", async () => {
    await chrome.storage.local.remove("account:0x01")
    await chrome.storage.local.set({
      "account:0x00": {
        address: "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty",
        encoded: "",
        encoding: { content: ["pkcs8", "sr25519"], type: ["none"], version: "3" },
        meta: { name: "Hardware Account", origin: "HARDWARE", isHardware: true },
      },
      "account:0x01": {
        ...legacyAccount,
        meta: { name: "Imported Account", origin: "SEED" },
      },
      "account:0x02": {
        address: "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y",
        ...encryptPjsKeystore(
          Uint8Array.from([
            ...PKCS8_HEADER,
            ...crypto.getRandomValues(new Uint8Array(64)),
            ...PKCS8_DIVIDER,
            ...crypto.getRandomValues(new Uint8Array(32)),
          ]),
          ["pkcs8", "sr25519"],
          "password B"
        ),
        meta: { name: "Another Imported Account", origin: "SEED" },
      },
    })

    expect(await unlock("password B")).toBe("incorrect")
    expect(await unlock("password A")).toBe("unlocked")
  })

  test("opens with an unlock record saved for a typo without moving it, and the real password still moves its account keystore", async () => {
    await saveUnlockRecord("a typo")

    expect(await unlock("a typo")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_only")
    expect((await storedKeyring()).hasPassword()).toBe(false)
    await lock()

    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("keystore_moved")
    expect(await passwordStore.get("secret")).toBeUndefined()
  })

  test("once its keystores moved into the keyring, trusts the unlock record over a keystore left behind", async () => {
    await saveUnlockRecord("password B")
    await markMigrationsApplied(SINGLE_PHRASE_MIGRATION, PJS_KEYRING_MIGRATION)

    expect(await unlock("password A")).toBe("incorrect")
    expect(await unlock("password B")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_moved")
  })

  test("until its keystores moved into the keyring, opens with an unlock record its keystore refuses, without moving it", async () => {
    await saveUnlockRecord("password B")
    await markMigrationsApplied(SINGLE_PHRASE_MIGRATION)

    expect(await unlock("password C")).toBe("incorrect")
    expect(await unlock("password B")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_only")
    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await passwordStore.get("secret")).toBeDefined()
    await lock()

    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("keystore_moved")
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
    expect(lastUnlockCheck).toBe("nothing_to_check")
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

describe("first unlock of a wallet whose only secrets are recovery phrases", () => {
  const phraseCipher = async (phrase: string, pass: string) => ({
    cipher: await encryptMnemonic(phrase, await passwordStore.transformPassword(pass)),
    confirmed: true,
  })

  const addPhrases = async (phrases: [phrase: string, pass: string][]) =>
    chrome.storage.local.set({
      mnemonics: Object.fromEntries(
        await Promise.all(
          phrases.map(async ([phrase, pass], index) => [
            `phrase-${index}`,
            {
              id: `phrase-${index}`,
              name: `Phrase ${index}`,
              ...(await phraseCipher(phrase, pass)),
            },
          ])
        )
      ),
    })

  beforeEach(() => seedWallet({}))

  test("refuses a password that opens none of its recovery phrases", async () => {
    await addPhrases([[mnemonic, "password A"]])

    expect(await unlock("password B")).toBe("incorrect")

    expect((await storedKeyring()).hasPassword()).toBe(false)
    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("phrase_moved")
    expect(
      await (await storedKeyring()).verifyPassword(
        await passwordStore.transformPassword("password A")
      )
    ).toBe(true)
  })

  test("accepts a password that opens a phrase it can't read", async () => {
    await chrome.storage.local.set({
      mnemonics: {
        unreadable: {
          id: "unreadable",
          name: "Unreadable",
          cipher: await encrypt(await passwordStore.transformPassword("password A"), {
            seed: "no prefix",
          }),
          confirmed: true,
        },
      },
    })

    expect(await unlock("password B")).toBe("incorrect")
    expect(await unlock("password A")).toBe("unlocked")
  })

  test("accepts the password of any one of its recovery phrases", async () => {
    await addPhrases([
      [mnemonic, "password A"],
      [otherMnemonic, "password B"],
    ])

    expect(await unlock("password B")).toBe("unlocked")
  })

  test.each(["nursery", "verifierCertificateMnemonic"])(
    "checks the password against its %s phrase when it has no other",
    async (storageKey) => {
      await chrome.storage.local.set({ [storageKey]: await phraseCipher(mnemonic, "password A") })

      expect(await unlock("password B")).toBe("incorrect")
      expect(await unlock("password A")).toBe("unlocked")
    }
  )

  test("once its phrases moved into the keyring, trusts the unlock record over a phrase left behind", async () => {
    await saveUnlockRecord("password B")
    await addPhrases([[mnemonic, "password A"]])
    await markMigrationsApplied(SINGLE_PHRASE_MIGRATION, PJS_KEYRING_MIGRATION)

    expect(await unlock("password A")).toBe("incorrect")
    expect(await unlock("password B")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_moved")
  })

  test("once version 1.19 copied its phrase, trusts the unlock record over the copy left behind", async () => {
    await saveUnlockRecord("password B")
    await chrome.storage.local.set({ nursery: await phraseCipher(mnemonic, "password A") })
    await markMigrationsApplied(SINGLE_PHRASE_MIGRATION)

    expect(await unlock("password A")).toBe("incorrect")
    expect(await unlock("password B")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_moved")
  })

  test("checks its recovery phrases before the copy an earlier version left behind", async () => {
    await addPhrases([[mnemonic, "password B"]])
    await chrome.storage.local.set({ nursery: await phraseCipher(mnemonic, "password A") })

    expect(await unlock("password A")).toBe("incorrect")
    expect(await unlock("password B")).toBe("unlocked")
  })

  test("opens with an unlock record saved for a typo without moving it, and the real password still moves its recovery phrase", async () => {
    await saveUnlockRecord("a typo")
    await addPhrases([[mnemonic, "password A"]])

    expect(await unlock("a typo")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("record_only")
    expect((await storedKeyring()).hasPassword()).toBe(false)
    await lock()

    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("phrase_moved")
    expect(await passwordStore.get("secret")).toBeUndefined()
  })

  test("makes the typed password the wallet's when no phrase holds a secret", async () => {
    await chrome.storage.local.set({
      mnemonics: { empty: { id: "empty", name: "Empty", confirmed: false } },
      nursery: { confirmed: false },
    })

    expect(await unlock("password A")).toBe("unlocked")
    expect(lastUnlockCheck).toBe("nothing_to_check")
  })
})
