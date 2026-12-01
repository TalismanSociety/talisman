import { encryptPjsKeystore } from "@talismn/crypto"
import { afterAll, beforeEach, describe, expect, test } from "vitest"

import { getMessageSenderFn } from "../../../../../tests/core/util"
import Extension from "../../../handlers/Extension"
import { extensionStores } from "../../../handlers/stores"
import { keyringStore } from "../../keyring/store"

const PKCS8_HEADER = new Uint8Array([48, 83, 2, 1, 1, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32])
const PKCS8_DIVIDER = new Uint8Array([161, 35, 3, 33, 0])
const legacyPassword = "legacy pw"

const saveLegacyRootAccount = () => {
  const pkcs8 = new Uint8Array([
    ...PKCS8_HEADER,
    ...new Uint8Array(64).fill(7),
    ...PKCS8_DIVIDER,
    ...new Uint8Array(32).fill(9),
  ])
  const keystore = encryptPjsKeystore(pkcs8, ["pkcs8", "sr25519"], legacyPassword)
  return chrome.storage.local.set({
    "account:0x0909": { address: "5Legacy", ...keystore, meta: { origin: "ROOT" } },
  })
}

describe("App handler on a wallet that predates the unlock record", () => {
  const { password } = extensionStores
  let messageSender: ReturnType<typeof getMessageSenderFn>

  const authenticate = (pass: string) => messageSender("pri(app.authenticate)", { pass })

  afterAll(async () => {
    await chrome.storage.local.clear()
  })

  beforeEach(async () => {
    await chrome.storage.local.clear()
    await keyringStore.reset()
    await password.replace({ isTrimmed: true, isHashed: false })
    await password.clearPassword("manual")

    messageSender = getMessageSenderFn(
      new Extension(extensionStores),
      chrome.runtime.connect("talismanTest")
    )
  })

  test("refuses a password that no legacy account can confirm", async () => {
    expect(await authenticate("anything")).toBe("incorrect")
    expect(password.isLoggedIn.value).toBe("FALSE")
    expect(await password.get("check")).toBeUndefined()
  })

  test("unlocks with the legacy account's password and sets up the unlock record", async () => {
    await saveLegacyRootAccount()

    expect(await authenticate("wrong")).toBe("incorrect")
    expect(await password.get("check")).toBeUndefined()

    expect(await authenticate(` ${legacyPassword} `)).toBe("unlocked")
    expect(await password.get("check")).toBeTruthy()

    await messageSender("pri(app.lock)", null)
    expect(await authenticate("wrong")).toBe("incorrect")
    expect(await authenticate(legacyPassword)).toBe("unlocked")
  })
})
