import { describe, expect, it } from "vitest"

import { getAccountKindFromSearchParams } from "./accountKinds"

const kindIdOf = (search: string) => getAccountKindFromSearchParams(new URLSearchParams(search))?.id

describe("getAccountKindFromSearchParams", () => {
  it.each([
    ["platform=ethereum", "ethereum"],
    ["platform=polkadot", "substrate"],
    ["type=polkadot", "substrate"],
    ["platform=solana", "solana"],
    ["platform=polkadot&curve=sr25519", "substrate"],
    ["platform=polkadot&curve=bittensor-mldsa65", "quantum-resistant"],
  ])("reads %s as %s", (search, id) => {
    expect(kindIdOf(search)).toBe(id)
  })

  it.each(["", "platform=bitcoin", "platform=ethereum&curve=bittensor-mldsa65", "curve=sr25519"])(
    "finds no kind in %j",
    (search) => {
      expect(kindIdOf(search)).toBeUndefined()
    }
  )
})
