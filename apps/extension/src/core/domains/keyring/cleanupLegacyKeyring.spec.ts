import { secp256k1 } from "@noble/curves/secp256k1.js"
import {
  base64,
  decodeSs58Address,
  deriveKeypair,
  entropyToSeed,
  type KeypairCurve,
  mnemonicToEntropy,
} from "@talismn/crypto"
import { Keyring } from "@talismn/keyring"
import { u8aConcat, u8aToHex } from "@talismn/util"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getMessageSenderFn } from "../../../../tests/core/util"
import Extension from "../../handlers/Extension"
import { extensionStores } from "../../handlers/stores"
import { passwordStore } from "../app/store.password"
import { encryptMnemonic, mnemonicsStore } from "../mnemonics/legacy/store.mnemonics"
import { cleanupLegacyKeyring, cleanupLegacyKeyringOnEachUnlock } from "./cleanupLegacyKeyring"
import { migrateFromPjsKeyring } from "./migrations/migrateFromPjsKeyring"
import { encodePjsKeyringPairJson } from "./pjsKeystore"
import { keyringStore } from "./store"

vi.mock("@talismn/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@talismn/crypto")>()
  return {
    ...actual,
    pbkdf2: ((hash, entropy, salt, _iterations, length) =>
      actual.pbkdf2(hash, entropy, salt, 1, length)) satisfies typeof actual.pbkdf2,
  }
})

vi.hoisted(() => vi.resetModules())
vi.mock("@noble/hashes/scrypt.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@noble/hashes/scrypt.js")>()
  return {
    ...actual,
    scrypt: ((password, salt, opts) =>
      actual.scrypt(password, salt, { ...opts, N: 1 << 10 })) satisfies typeof actual.scrypt,
  }
})

vi.setConfig({ testTimeout: 60_000 })

const MNEMONIC = "seed sock milk update focus rotate barely fade car face mechanic mercy"
const OTHER_MNEMONIC = "legal winner thank year wave sausage worth useful legal winner thank yellow"
const WATCHED_ADDRESS = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const CONTACT_ADDRESS = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"

const isLegacyKey = (key: string) =>
  key.startsWith("account:0x") ||
  [
    "mnemonics",
    "nursery",
    "verifierCertificateMnemonic",
    "addressBook",
    "passwordPjsBackup",
  ].includes(key)

const getLegacyKeys = async () =>
  Object.keys(await chrome.storage.local.get(null))
    .filter(isLegacyKey)
    .sort()

const ETHEREUM_PATH = "m/44'/60'/0'/0/0"
const PKCS8_HEADER = new Uint8Array([48, 83, 2, 1, 1, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32])
const PKCS8_DIVIDER = new Uint8Array([161, 35, 3, 33, 0])

const deriveAccount = async (path: string, curve: KeypairCurve = "sr25519") =>
  deriveKeypair(await entropyToSeed(mnemonicToEntropy(MNEMONIC), curve), path, curve)

const addLegacyKeystore = async (password: string, path: string, meta: Record<string, unknown>) => {
  const { address, publicKey, secretKey } = await deriveAccount(path)
  const key = `account:${u8aToHex(publicKey)}`
  const json = encodePjsKeyringPairJson({ address, curve: "sr25519" }, secretKey, password)
  await chrome.storage.local.set({ [key]: { ...json, meta: { name: path, ...meta } } })
  return { key, address }
}

/** polkadot-js stores an ethereum keystore under its address, with its compressed public key as `address` */
const addLegacyEthereumKeystore = async (password: string, meta: Record<string, unknown>) => {
  const { address, publicKey, secretKey } = await deriveAccount(ETHEREUM_PATH, "ethereum")
  const key = `account:${address.toLowerCase()}`
  const json = encodePjsKeyringPairJson({ address, curve: "ethereum" }, secretKey, password)
  const compressedPublicKey = u8aToHex(secp256k1.Point.fromBytes(publicKey).toBytes(true))
  await chrome.storage.local.set({
    [key]: { ...json, address: compressedPublicKey, meta: { name: "Ethereum", ...meta } },
  })
  return { key, address }
}

/** polkadot-js saved an account without a secret (watched, ledger, QR) as an unencrypted pkcs8 with an empty secret */
const addLegacyWatchedAccount = async (address: string) => {
  const [publicKey] = decodeSs58Address(address)
  const key = `account:${u8aToHex(publicKey)}`
  await chrome.storage.local.set({
    [key]: {
      address,
      encoded: base64.encode(u8aConcat(PKCS8_HEADER, PKCS8_DIVIDER, publicKey)),
      encoding: { content: ["pkcs8", "sr25519"], type: ["none"], version: "3" },
      meta: { name: "Watched", origin: "WATCHED" },
    },
  })
  return { key }
}

/** What a wallet held before the keyring migration, which older versions kept after it */
const addLegacyData = async (password: string) => {
  const mnemonicId = (await mnemonicsStore.add("Legacy", MNEMONIC, password, undefined, true))
    .val as string
  const derived = await addLegacyKeystore(password, "//0", {
    origin: "DERIVED",
    derivedMnemonicId: mnemonicId,
    derivationPath: "//0",
  })
  const imported = await addLegacyKeystore(password, "//1", { origin: "JSON" })
  const root = await addLegacyKeystore(password, "//2", { origin: "ROOT" })
  const ethereum = await addLegacyEthereumKeystore(password, {
    origin: "DERIVED",
    derivedMnemonicId: mnemonicId,
    derivationPath: `/${ETHEREUM_PATH}`,
  })
  const watched = await addLegacyWatchedAccount(WATCHED_ADDRESS)
  await chrome.storage.local.set({
    nursery: { cipher: await encryptMnemonic(MNEMONIC, password), confirmed: true },
    addressBook: {
      [CONTACT_ADDRESS]: { address: CONTACT_ADDRESS, addressType: "ss58", name: "Contact" },
    },
    passwordPjsBackup: await extensionStores.password.get(),
  })
  return { derived, imported, root, ethereum, watched }
}

/** Changes the keyring's password without a new unlock, as a half-saved password change left it */
const changeKeyringPassword = async (from: string, to: string) => {
  const { isTrimmed, isHashed, salt } = await passwordStore.get()
  await keyringStore.changePassword(from, to, { isTrimmed, isHashed, salt })
}

describe("cleanupLegacyKeyring", () => {
  let password: string
  let messageSender: ReturnType<typeof getMessageSenderFn>

  beforeEach(async () => {
    vi.restoreAllMocks()
    await chrome.storage.local.clear()
    await keyringStore.reset()

    messageSender = getMessageSenderFn(
      new Extension(extensionStores),
      chrome.runtime.connect("talismanTest")
    )
    await messageSender("pri(app.onboardCreatePassword)", {
      pass: "passw0rd",
      passConfirm: "passw0rd",
    })
    password = (await extensionStores.password.getPassword()) as string
  })

  /** A wallet that went through the keyring migration, with the legacy data still there */
  const addMigratedLegacyData = async () => {
    const legacy = await addLegacyData(password)
    expect(await migrateFromPjsKeyring.forward.apply({ password })).toBe(true)
    return legacy
  }

  it("deletes the legacy data once the keyring opens its own copy", async () => {
    const { derived, imported, root, ethereum } = await addMigratedLegacyData()
    expect(await getLegacyKeys()).toHaveLength(9)

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual([])
    const mnemonicId = (await keyringStore.getExistingMnemonicId(MNEMONIC)) as string
    expect(await keyringStore.getMnemonicText(mnemonicId, password)).toBe(MNEMONIC)
    for (const { address } of [derived, imported, root, ethereum])
      expect(await keyringStore.getAccount(address)).toMatchObject({ type: "keypair" })
    expect(await keyringStore.getAccount(WATCHED_ADDRESS)).toMatchObject({ type: "watch-only" })
    expect(await keyringStore.getAccount(CONTACT_ADDRESS)).toMatchObject({ type: "contact" })
  })

  it("keeps what the keyring doesn't hold, and the password backup with it", async () => {
    const { derived, imported } = await addMigratedLegacyData()
    await keyringStore.removeAccount(derived.address)
    await keyringStore.removeAccount(imported.address)
    await keyringStore.addAccountExternal({
      type: "watch-only",
      address: imported.address,
      name: "Same address, no secret",
      isPortfolio: false,
    })
    const unmigratedId = (await mnemonicsStore.add("Unmigrated", OTHER_MNEMONIC, password))
      .val as string
    await chrome.storage.local.set({
      verifierCertificateMnemonic: {
        cipher: await encryptMnemonic(MNEMONIC, "another password"),
        confirmed: true,
      },
    })

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual(
      [
        derived.key,
        imported.key,
        "mnemonics",
        "passwordPjsBackup",
        "verifierCertificateMnemonic",
      ].sort()
    )
    expect(Object.keys(await mnemonicsStore.get())).toEqual([unmigratedId])
  })

  it("keeps the password backup while it keeps a recovery phrase", async () => {
    await addMigratedLegacyData()
    await mnemonicsStore.add("Unmigrated", OTHER_MNEMONIC, password)

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual(["mnemonics", "passwordPjsBackup"])
  })

  it("keeps an account without a secret and a contact that the keyring doesn't hold", async () => {
    const { watched } = await addMigratedLegacyData()
    await keyringStore.removeAccount(WATCHED_ADDRESS)
    await keyringStore.removeAccount(CONTACT_ADDRESS)

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual([watched.key, "addressBook", "passwordPjsBackup"].sort())
  })

  it("keeps a keystore that holds a secret whatever its label, unless the keyring opens it", async () => {
    await addMigratedLegacyData()
    const labelledWatched = await addLegacyKeystore(password, "//3", { origin: "WATCHED" })
    await keyringStore.addAccountExternal({
      type: "watch-only",
      address: labelledWatched.address,
      name: "Same address, no secret",
      isPortfolio: false,
    })

    const unencrypted = await deriveAccount("//4")
    const unencryptedKey = `account:${u8aToHex(unencrypted.publicKey)}`
    await chrome.storage.local.set({
      [unencryptedKey]: {
        address: unencrypted.address,
        encoded: base64.encode(
          u8aConcat(PKCS8_HEADER, unencrypted.secretKey, PKCS8_DIVIDER, unencrypted.publicKey)
        ),
        encoding: { content: ["pkcs8", "sr25519"], type: ["none"], version: "3" },
        meta: { name: "Unencrypted", origin: "LEDGER" },
      },
    })
    await keyringStore.addAccountExternal({
      type: "watch-only",
      address: unencrypted.address,
      name: "Same address, no secret",
      isPortfolio: false,
    })

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual(
      [labelledWatched.key, unencryptedKey, "passwordPjsBackup"].sort()
    )
  })

  it("keeps the recovery phrases left under the password before a change", async () => {
    await addMigratedLegacyData()
    await messageSender("pri(app.changePassword)", {
      currentPw: "passw0rd",
      newPw: "a newer passw0rd",
      newPwConfirm: "a newer passw0rd",
    })
    const newPassword = (await extensionStores.password.getPassword()) as string
    expect(newPassword).not.toBe(password)

    expect(await cleanupLegacyKeyring(newPassword)).toBe(true)

    expect(await getLegacyKeys()).toEqual(["mnemonics", "nursery", "passwordPjsBackup"])
  })

  it("keeps a recovery phrase whose keyring entry holds another phrase under its id", async () => {
    const keyring = Keyring.create()
    const { id: legacyPhraseId } = await keyring.addMnemonic(
      { name: "Legacy", mnemonic: MNEMONIC, confirmed: true },
      password
    )
    const otherKeyring = Keyring.create()
    await otherKeyring.addMnemonic(
      { name: "Other", mnemonic: OTHER_MNEMONIC, confirmed: true },
      password
    )
    const json = otherKeyring.toJson()
    json.mnemonics[0].id = legacyPhraseId
    await keyringStore.restore(json, password, password)
    await mnemonicsStore.add("Legacy", MNEMONIC, password, undefined, true)

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual(["mnemonics"])
  })

  it("deletes a recovery phrase store that holds no phrase", async () => {
    await addMigratedLegacyData()
    await chrome.storage.local.set({ nursery: { confirmed: false } })

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual([])
  })

  it("cleans up a wallet whose keyring holds no secret", async () => {
    await addLegacyWatchedAccount(WATCHED_ADDRESS)
    expect(await migrateFromPjsKeyring.forward.apply({ password })).toBe(true)

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    expect(await getLegacyKeys()).toEqual([])
    expect(await keyringStore.getAccount(WATCHED_ADDRESS)).toMatchObject({ type: "watch-only" })
  })

  it("waits for a keyring that opens with the password", async () => {
    await addMigratedLegacyData()
    await changeKeyringPassword(password, "a newer password")
    const legacyKeys = await getLegacyKeys()

    expect(await cleanupLegacyKeyring(password)).toBe(false)
    expect(await getLegacyKeys()).toEqual(legacyKeys)

    await changeKeyringPassword("a newer password", password)
    expect(await cleanupLegacyKeyring(password)).toBe(true)
    expect(await getLegacyKeys()).toEqual([])
  })

  it("runs again after storage fails, and not once it's done", async () => {
    await addMigratedLegacyData()
    const legacyKeys = await getLegacyKeys()
    vi.spyOn(chrome.storage.local, "remove").mockRejectedValueOnce(new Error("quota"))

    expect(await cleanupLegacyKeyring(password)).toBe(false)
    expect(await getLegacyKeys()).toEqual(legacyKeys)

    vi.spyOn(chrome.storage.local, "get").mockRejectedValueOnce(new Error("unavailable"))
    expect(await cleanupLegacyKeyring(password)).toBe(false)
    expect(await getLegacyKeys()).toEqual(legacyKeys)

    expect(await cleanupLegacyKeyring(password)).toBe(true)
    expect(await getLegacyKeys()).toEqual([])

    await addLegacyData(password)
    expect(await cleanupLegacyKeyring(password)).toBe(true)
    expect(await getLegacyKeys()).toEqual(legacyKeys)
  })

  it("changes nothing in a wallet without legacy data", async () => {
    await keyringStore.addMnemonic({ name: "Current", mnemonic: MNEMONIC, confirmed: true })
    const storage = await chrome.storage.local.get(null)

    expect(await cleanupLegacyKeyring(password)).toBe(true)

    const { legacyKeyringCleanedUp, ...after } = await chrome.storage.local.get(null)
    expect(legacyKeyringCleanedUp).toBe(true)
    expect(after).toEqual(storage)
  })

  describe("at each unlock", () => {
    const unlock = async () => {
      await passwordStore.clearPassword("manual")
      await passwordStore.setPassword(password, { method: "password", passwordCheck: "keyring" })
    }

    it("runs at unlock and stops listening once it's done", async () => {
      await addMigratedLegacyData()

      cleanupLegacyKeyringOnEachUnlock()
      await vi.waitFor(async () => expect(await getLegacyKeys()).toEqual([]))

      await chrome.storage.local.remove("legacyKeyringCleanedUp")
      await addLegacyData(password)
      const legacyKeys = await getLegacyKeys()
      await unlock()
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(await getLegacyKeys()).toEqual(legacyKeys)
    })

    it("retries at the next unlock until it's done", async () => {
      await addMigratedLegacyData()
      const legacyKeys = await getLegacyKeys()
      await changeKeyringPassword(password, "a newer password")

      cleanupLegacyKeyringOnEachUnlock()
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(await getLegacyKeys()).toEqual(legacyKeys)

      await changeKeyringPassword("a newer password", password)
      await unlock()
      await vi.waitFor(async () => expect(await getLegacyKeys()).toEqual([]))
    })

    it("runs once at a time, however many times it's started", async () => {
      await addMigratedLegacyData()
      const storageGet = vi.spyOn(chrome.storage.local, "get")

      cleanupLegacyKeyringOnEachUnlock()
      cleanupLegacyKeyringOnEachUnlock()
      await vi.waitFor(async () => expect(await getLegacyKeys()).toEqual([]))

      const doneFlagReads = storageGet.mock.calls.filter(
        ([key]) => key === "legacyKeyringCleanedUp"
      )
      expect(doneFlagReads).toHaveLength(1)
    })

    it("skips an unlock that comes while it runs", async () => {
      await addMigratedLegacyData()
      let releaseFirstRun = () => {}
      const firstRunHeld = new Promise<void>((resolve) => {
        releaseFirstRun = resolve
      })
      let passwordReads = 0
      vi.spyOn(passwordStore, "getPassword").mockImplementation(async () => {
        if (++passwordReads === 1) await firstRunHeld
        return password
      })

      cleanupLegacyKeyringOnEachUnlock()
      await vi.waitFor(() => expect(passwordReads).toBe(1))
      await unlock()
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(passwordReads).toBe(1)

      releaseFirstRun()
      await vi.waitFor(async () => expect(await getLegacyKeys()).toEqual([]))
    })
  })
})
