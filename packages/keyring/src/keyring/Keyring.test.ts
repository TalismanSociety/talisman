import {
  base58,
  deriveKeypair,
  encodeBittensorPqReceivingAddress,
  entropyToSeed,
  hex,
  type KeypairCurve,
  mnemonicToEntropy,
} from "@talismn/crypto"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { Keyring } from "./Keyring"

// PBKDF2 at 100k iterations costs ~50ms per secret and is encryption.test's subject, not this one's
vi.mock("@talismn/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@talismn/crypto")>()
  return {
    ...actual,
    pbkdf2: ((hash, entropy, salt, _iterations, length) =>
      actual.pbkdf2(hash, entropy, salt, 1, length)) satisfies typeof actual.pbkdf2,
  }
})

const MNEMONIC = {
  name: "test",
  mnemonic: "test test test test test test test test test test test junk",
  confirmed: true,
}
const DERIVATION_PATH_SUBSTRATE = "//Alice"
const DERIVATION_PATH_ETHEREUM = "m/44'/60'/0'/0/0"
const DERIVATION_PATH_SOLANA = "m/44'/501'/0'/0'"

const QUANTUM_RESISTANT_MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art"
const VALID_PASSWORD = " VALID_PASSWORD 😎 "
const WRONG_PASSWORD = " WRONG_PASSWORD 😡 "
const WRONG_PASSWORD_2 = VALID_PASSWORD.trim()

let keyring: Keyring
let mnemonicId: string

describe("keyring", () => {
  beforeAll(async () => {
    keyring = Keyring.create()

    const created = await keyring.addMnemonic(MNEMONIC, VALID_PASSWORD)
    mnemonicId = created.id

    expect("entropy" in created).toBeFalsy()
  })

  it("retrieve mnemonic text", async () => {
    const mnemonic = await keyring.getMnemonicText(mnemonicId, VALID_PASSWORD)
    expect(mnemonic).toEqual(MNEMONIC.mnemonic)
  })

  it("cannot retrieve mnemonic text with wrong password", async () => {
    await expect(() => keyring.getMnemonicText(mnemonicId, WRONG_PASSWORD)).rejects.toThrow(
      "Failed to decrypt data"
    )
    await expect(() => keyring.getMnemonicText(mnemonicId, WRONG_PASSWORD_2)).rejects.toThrow(
      "Failed to decrypt data"
    )
  })

  it("cannot add an account with a wrong password", async () => {
    await expect(() =>
      keyring.addAccountDerive(
        {
          type: "existing-mnemonic",
          mnemonicId,
          curve: "ed25519",
          derivationPath: DERIVATION_PATH_SUBSTRATE,
          name: "My account",
        },
        WRONG_PASSWORD
      )
    ).rejects.toThrow("Invalid password")
  })

  it("rejects duplicate mnemonic", () => {
    return expect(() =>
      keyring.addMnemonic(
        {
          ...MNEMONIC,
          name: "duplicate",
          confirmed: false,
        },
        VALID_PASSWORD
      )
    ).rejects.toThrow("Mnemonic already exists")
  })

  it("rejects invalid mnemonic", async () => {
    await expect(() =>
      keyring.addMnemonic(
        {
          ...MNEMONIC,
          name: "duplicate",
          mnemonic: MNEMONIC.mnemonic.replace("junk", "test"),
          confirmed: false,
        },
        VALID_PASSWORD
      )
    ).rejects.toThrow("Invalid mnemonic")
  })

  it("add account watch-only", () => {
    keyring.addAccountExternal({
      type: "watch-only",
      address: "D85kXmhRyMQGC7jg59n523H7sb6ZBj3Mn3puusP2TshQLGx",
      name: "My contact",
      isPortfolio: true,
    })

    expect(keyring.getAccount("D85kXmhRyMQGC7jg59n523H7sb6ZBj3Mn3puusP2TshQLGx")).toBeTruthy()
  })

  it("add account contact", () => {
    keyring.addAccountExternal({
      type: "contact",
      address: "0x70045A9F59A354550EC0272f73AAe03B01Fb8a7a",
      name: "My contact",
      genesisHash: "0xdeadbeef",
    })

    expect(keyring.getAccount("0x70045A9F59A354550EC0272f73AAe03B01Fb8a7a")).toBeTruthy()
  })

  it("add account ecdsa from secret", () => testAddFromSecret("ecdsa", DERIVATION_PATH_SUBSTRATE))
  it("add account ecdsa from mnemonic", () =>
    testAddFromMnemonic("ecdsa", DERIVATION_PATH_SUBSTRATE))

  it("add account sr25519 from secret", () =>
    testAddFromSecret("sr25519", DERIVATION_PATH_SUBSTRATE))
  it("add account sr25519 from mnemonic", () =>
    testAddFromMnemonic("sr25519", DERIVATION_PATH_SUBSTRATE))

  it("add account ed25519 from secret", () =>
    testAddFromSecret("ed25519", DERIVATION_PATH_SUBSTRATE))
  it("add account ed25519 from mnemonic", () =>
    testAddFromMnemonic("ed25519", DERIVATION_PATH_SUBSTRATE))

  it("add account ethereum from secret", () =>
    testAddFromSecret("ethereum", DERIVATION_PATH_ETHEREUM))
  it("add account ethereum from mnemonic", () =>
    testAddFromMnemonic("ethereum", DERIVATION_PATH_ETHEREUM))

  it("add account solana from secret", () => testAddFromSecret("solana", DERIVATION_PATH_SOLANA))
  it("add account solana from mnemonic", () =>
    testAddFromMnemonic("solana", DERIVATION_PATH_SOLANA))

  it("rotating quantum-resistant accounts keep the descriptor they register with", async () => {
    const keyring = Keyring.create()
    const account = await keyring.addAccountDerive(
      {
        type: "new-mnemonic",
        name: "rotating",
        mnemonicName: "quantum",
        mnemonic: QUANTUM_RESISTANT_MNEMONIC,
        confirmed: true,
        curve: "bittensor-mldsa65-rotating",
        derivationPath: "",
      },
      VALID_PASSWORD
    )
    const standard = await keyring.addAccountDerive(
      {
        type: "existing-mnemonic",
        mnemonicId: keyring.getMnemonics()[0]!.id,
        name: "standard",
        curve: "bittensor-mldsa65",
        derivationPath: "",
      },
      VALID_PASSWORD
    )

    if (account.type !== "keypair" || standard.type !== "keypair")
      throw new Error("keypair expected")
    expect(account.bittensorPqDescriptor).toMatch(/^0x0204[0-9a-f]{128}$/)
    expect(() =>
      encodeBittensorPqReceivingAddress(hex.decode(account.bittensorPqDescriptor!.slice(2)))
    ).not.toThrow()
    expect(standard.bittensorPqDescriptor).toBeUndefined()
  })

  it("rotating Falcon accounts keep their descriptor, fixed ones have none", async () => {
    const keyring = Keyring.create()
    const rotating = await keyring.addAccountDerive(
      {
        type: "new-mnemonic",
        name: "rotating",
        mnemonicName: "quantum",
        mnemonic: QUANTUM_RESISTANT_MNEMONIC,
        confirmed: true,
        curve: "bittensor-falcon1024-rotating",
        derivationPath: "",
      },
      VALID_PASSWORD
    )
    const fixed = await keyring.addAccountDerive(
      {
        type: "existing-mnemonic",
        mnemonicId: keyring.getMnemonics()[0]!.id,
        name: "fixed",
        curve: "bittensor-falcon512",
        derivationPath: "",
      },
      VALID_PASSWORD
    )

    if (rotating.type !== "keypair" || fixed.type !== "keypair") throw new Error("keypair expected")
    expect(rotating.bittensorPqDescriptor).toMatch(/^0x0208[0-9a-f]{128}$/)
    expect(fixed.bittensorPqDescriptor).toBeUndefined()
    expect(fixed.address).not.toBe(rotating.address)
  })

  it("can export", async () => {
    const derived = await keyring.addAccountDerive(
      {
        type: "existing-mnemonic",
        mnemonicId,
        curve: "ed25519",
        derivationPath: DERIVATION_PATH_SUBSTRATE,
        name: "My account",
      },
      VALID_PASSWORD
    )

    const restored = Keyring.load(keyring.toJson())

    expect(JSON.stringify(restored.getAccounts())).toEqual(JSON.stringify(keyring.getAccounts()))

    const restoredMnemonic = await restored.getMnemonicText(mnemonicId, VALID_PASSWORD)
    expect(restoredMnemonic).toEqual(MNEMONIC.mnemonic)

    const originalSecret = await keyring.getAccountSecretKey(derived.address, VALID_PASSWORD)
    const restoredSecret = await restored.getAccountSecretKey(derived.address, VALID_PASSWORD)

    expect(base58.encode(originalSecret)).toEqual(base58.encode(restoredSecret))
  })
})

const testAddFromSecret = async (curve: KeypairCurve, derivationPath: string) => {
  const entropy = mnemonicToEntropy(MNEMONIC.mnemonic)
  const seed = await entropyToSeed(entropy, curve)
  const pair = deriveKeypair(seed, derivationPath, curve)

  await keyring.addAccountKeypair(
    {
      curve,
      secretKey: pair.secretKey,
      name: "My account",
    },
    VALID_PASSWORD
  )

  expect(keyring.getAccount(pair.address)).toBeTruthy()
  expect(() => keyring.removeAccount(pair.address)).not.toThrow()
  expect(keyring.getAccount(pair.address)).toBeNull()
}

const testAddFromMnemonic = async (curve: KeypairCurve, derivationPath: string) => {
  const { address } = await keyring.addAccountDerive(
    {
      type: "existing-mnemonic",
      mnemonicId,
      curve,
      derivationPath,
      name: "My account",
    },
    VALID_PASSWORD
  )

  expect(keyring.getAccount(address)).toBeTruthy()
  expect(() => keyring.removeAccount(address)).not.toThrow()
  expect(keyring.getAccount(address)).toBeNull()
}
