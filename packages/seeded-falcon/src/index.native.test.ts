import { afterEach, describe, expect, it } from "vitest"

import {
  FALCON512_FIXED_PROFILE,
  type FalconProfile,
  getFalconLengths,
  getFalconPublicKey,
  isFalconAvailable,
  setFalconBackend,
  signFalconDigest,
  verifyFalconDigest,
} from "./index.native"
import { nativeBackend } from "./nativeBackend"
import { wasmBackend } from "./wasmBackend"

describe("the react-native entry", () => {
  it("reports Falcon as unavailable and refuses to sign", () => {
    expect(isFalconAvailable()).toBe(false)
    expect(() => getFalconPublicKey(FALCON512_FIXED_PROFILE, new Uint8Array(32))).toThrow(
      "Falcon accounts are not available on this platform yet"
    )
    expect(() =>
      signFalconDigest(
        FALCON512_FIXED_PROFILE,
        new Uint8Array(32),
        new Uint8Array(64),
        new Uint8Array(32)
      )
    ).toThrow("not available on this platform")
  })

  it("keeps the shared profiles and input checks", () => {
    const { publicKey, signature } = getFalconLengths(FALCON512_FIXED_PROFILE)

    expect([publicKey, signature]).toEqual([897, 666])
    expect(() => getFalconPublicKey(FALCON512_FIXED_PROFILE, new Uint8Array(31))).toThrow(
      "32 bytes"
    )
    expect(
      verifyFalconDigest(
        FALCON512_FIXED_PROFILE,
        new Uint8Array(1),
        new Uint8Array(64),
        new Uint8Array(666)
      )
    ).toBe(false)
  })

  it.each<unknown>([263, 262, 0, 5, 10, "7"])(
    "rejects profile %j before reaching the backend",
    (profile) => {
      expect(() => getFalconPublicKey(profile as FalconProfile, new Uint8Array(32))).toThrow(
        "Unsupported Falcon profile"
      )
    }
  )

  describe("with a backend installed", () => {
    afterEach(() => setFalconBackend(nativeBackend))

    it("derives, signs and verifies through it", () => {
      setFalconBackend(wasmBackend)
      const seed = new Uint8Array(32).fill(7)
      const digest = new Uint8Array(64).fill(1)

      expect(isFalconAvailable()).toBe(true)
      const publicKey = getFalconPublicKey(FALCON512_FIXED_PROFILE, seed)
      const signature = signFalconDigest(FALCON512_FIXED_PROFILE, seed, digest, new Uint8Array(32))
      expect(verifyFalconDigest(FALCON512_FIXED_PROFILE, publicKey, digest, signature)).toBe(true)
    })

    it("still checks the inputs before reaching it", () => {
      setFalconBackend(wasmBackend)
      expect(() => getFalconPublicKey(FALCON512_FIXED_PROFILE, new Uint8Array(31))).toThrow(
        "32 bytes"
      )
    })
  })
})
