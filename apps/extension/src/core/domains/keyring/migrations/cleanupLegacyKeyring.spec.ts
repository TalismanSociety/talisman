import { secp256k1 } from "@noble/curves/secp256k1.js"
import {
  base64,
  deriveKeypair,
  entropyToSeed,
  type KeypairCurve,
  mnemonicToEntropy,
} from "@talismn/crypto"
import { u8aConcat, u8aToHex } from "@talismn/util"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores } from "../../../handlers/stores"
import { encryptMnemonic, mnemonicsStore } from "../../mnemonics/legacy/store.mnemonics"
import { encodePjsKeyringPairJson } from "../pjsKeystore"
import { keyringStore } from "../store"
import { migrateCleanupLegacyKeyring } from "./cleanupLegacyKeyring"
import { migrateFromPjsKeyring } from "./migrateFromPjsKeyring"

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
  const publicKey = new Uint8Array(32).fill(1)
  await chrome.storage.local.set({
    [`account:${u8aToHex(publicKey)}`]: {
      address,
      encoded: base64.encode(u8aConcat(PKCS8_HEADER, PKCS8_DIVIDER, publicKey)),
      encoding: { content: ["pkcs8", "sr25519"], type: ["none"], version: "3" },
      meta: { name: "Watched", origin: "WATCHED" },
    },
  })
}

/** What a wallet held before the keyring migration, which older versions kept after it */
const addLegacyData = async (password: string) => {
  const mnemonicId = (await mnemonicsStore.add("Legacy", MNEMONIC, password)).val as string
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
  await addLegacyWatchedAccount(WATCHED_ADDRESS)
  await chrome.storage.local.set({
    nursery: { cipher: await encryptMnemonic(MNEMONIC, password), confirmed: true },
    addressBook: {
      [CONTACT_ADDRESS]: { address: CONTACT_ADDRESS, addressType: "ss58", name: "Contact" },
    },
    passwordPjsBackup: await extensionStores.password.get(),
  })
  return { derived, imported, root, ethereum }
}

const ALL_LEGACY_KEYS_PATTERN = expect.arrayContaining([
  "addressBook",
  "mnemonics",
  "nursery",
  "passwordPjsBackup",
])

describe("cleanupLegacyKeyring", () => {
  let password: string

  beforeEach(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()

    const messageSender = getMessageSenderFn(
      new Extension(extensionStores),
      chrome.runtime.connect("talismanTest")
    )
    await messageSender("pri(app.onboardCreatePassword)", {
      pass: "passw0rd",
      passConfirm: "passw0rd",
    })
    password = (await extensionStores.password.getPassword()) as string
  })

  it("deletes the legacy data at the end of the keyring migration", async () => {
    const { derived, imported, root, ethereum } = await addLegacyData(password)
    expect(await getLegacyKeys()).toHaveLength(9)

    expect(await migrateFromPjsKeyring.forward.apply({ password })).toBe(true)

    expect(await getLegacyKeys()).toEqual([])
    const mnemonicId = (await keyringStore.getExistingMnemonicId(MNEMONIC)) as string
    expect(await keyringStore.getMnemonicText(mnemonicId, password)).toBe(MNEMONIC)
    for (const { address } of [derived, imported, root, ethereum])
      expect(await keyringStore.getAccount(address)).toMatchObject({ type: "keypair" })
    expect(await keyringStore.getAccount(WATCHED_ADDRESS)).toMatchObject({ type: "watch-only" })
    expect(await keyringStore.getAccount(CONTACT_ADDRESS)).toMatchObject({ type: "contact" })
  })

  it("deletes the legacy data that an earlier keyring migration left behind", async () => {
    await addLegacyData(password)
    await migrateFromPjsKeyring.forward.apply({ password })
    await addLegacyData(password)
    expect(await getLegacyKeys()).toHaveLength(9)

    expect(await migrateCleanupLegacyKeyring.forward.apply({ password })).toBe(true)

    expect(await getLegacyKeys()).toEqual([])
  })

  it("keeps what the keyring doesn't hold, and the password backup with it", async () => {
    await addLegacyData(password)
    await migrateFromPjsKeyring.forward.apply({ password })
    const { derived, imported } = await addLegacyData(password)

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

    expect(await migrateCleanupLegacyKeyring.forward.apply({ password })).toBe(true)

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

  it("keeps the copies that the session password can't open in the keyring", async () => {
    await addLegacyData(password)
    await migrateFromPjsKeyring.forward.apply({ password })
    const { derived, imported, root, ethereum } = await addLegacyData(password)
    await keyringStore.changePassword(password, "a newer password")

    expect(await migrateCleanupLegacyKeyring.forward.apply({ password })).toBe(true)

    expect(await getLegacyKeys()).toEqual(
      [
        derived.key,
        imported.key,
        root.key,
        ethereum.key,
        "mnemonics",
        "nursery",
        "passwordPjsBackup",
      ].sort()
    )
  })

  it("keeps the login keystore while the login record doesn't match the password", async () => {
    await addLegacyData(password)
    await migrateFromPjsKeyring.forward.apply({ password })
    const { root } = await addLegacyData(password)
    await extensionStores.password.set({ secret: undefined, check: undefined })

    expect(await migrateCleanupLegacyKeyring.forward.apply({ password })).toBe(true)

    expect(await getLegacyKeys()).toEqual([root.key, "passwordPjsBackup"].sort())
  })

  it("changes nothing when the legacy data is already gone", async () => {
    await addLegacyData(password)
    await migrateFromPjsKeyring.forward.apply({ password })
    const storage = await chrome.storage.local.get(null)

    expect(await migrateCleanupLegacyKeyring.forward.apply({ password })).toBe(true)

    expect(await chrome.storage.local.get(null)).toEqual(storage)
  })

  it("succeeds without deleting the rest when storage fails", async () => {
    await addLegacyData(password)
    await migrateFromPjsKeyring.forward.apply({ password })
    await addLegacyData(password)
    vi.spyOn(chrome.storage.local, "remove").mockRejectedValueOnce(new Error("quota"))

    expect(await migrateCleanupLegacyKeyring.forward.apply({ password })).toBe(true)

    expect(await getLegacyKeys()).toEqual(ALL_LEGACY_KEYS_PATTERN)
  })
})
