import { addressFromPublicKey, hex } from "@talismn/crypto"
import { describe, expect, it } from "vitest"

import {
  getRegistrationDescriptor,
  isSameDescriptor,
  parseReceivingAddress,
} from "./receivingAddress"

const HASHED_RECEIVING_ADDRESS = "tao_AQEHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2_GKIFP7N0l"
const HASHED_ACCOUNT_ID = hex.decode(
  "f62033bc328d3b69d96c86c70c5f8bde9ca1d14d83787c5fb3fb7276b7121ea3"
)
const COMMITMENT = `0x${"07".repeat(32)}`

describe("parseReceivingAddress", () => {
  it("resolves a classical receiving address to its account", () => {
    const recipient = parseReceivingAddress(HASHED_RECEIVING_ADDRESS)
    expect(recipient?.kind).toBe("hashed")
    expect(recipient?.address).toBe(addressFromPublicKey(HASHED_ACCOUNT_ID, "ss58"))
  })

  it("rejects a receiving address with a broken checksum", () => {
    expect(parseReceivingAddress(`${HASHED_RECEIVING_ADDRESS.slice(0, -1)}m`)).toBeNull()
  })

  it("rejects a bare receiving address prefix", () => {
    expect(parseReceivingAddress("tao_")).toBeNull()
  })

  it("ignores ordinary addresses", () => {
    expect(parseReceivingAddress("5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C")).toBeNull()
  })
})

describe("registration descriptor", () => {
  const recipient = parseReceivingAddress(HASHED_RECEIVING_ADDRESS)
  if (!recipient) throw new Error("reference vector must parse")

  it("encodes a classical descriptor the way the chain stores it", () => {
    expect(getRegistrationDescriptor(recipient)).toEqual({
      type: "Classical",
      value: { version: 1, scheme: { type: "Sr25519" }, initial_commitment: COMMITMENT },
    })
  })

  it("matches the stored record of the same account only", () => {
    const stored = { version: 1, scheme: { type: "Sr25519" }, initial_commitment: COMMITMENT }
    expect(isSameDescriptor(stored, recipient)).toBe(true)
    expect(isSameDescriptor({ ...stored, scheme: { type: "Ed25519" } }, recipient)).toBe(false)
    expect(
      isSameDescriptor({ ...stored, initial_commitment: `0x${"08".repeat(32)}` }, recipient)
    ).toBe(false)
  })
})
