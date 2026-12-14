import { describe, expect, it } from "vitest"

import {
  getAccountKindFromCurve,
  getAccountKindFromSearchParams,
  getQuantumResistantKind,
  isQuantumResistantKind,
} from "./accountKinds"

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

describe("quantum-resistant account kinds", () => {
  it.each([
    ["ML-DSA-65", "fixed", "bittensor-mldsa65"],
    ["ML-DSA-65", "rotating", "bittensor-mldsa65-rotating"],
    ["Falcon-512", "fixed", "bittensor-falcon512"],
    ["Falcon-512", "rotating", "bittensor-falcon512-rotating"],
    ["Falcon-1024", "fixed", "bittensor-falcon1024"],
    ["Falcon-1024", "rotating", "bittensor-falcon1024-rotating"],
  ] as const)("finds the %s %s kind, for curve %s", (scheme, mode, curve) => {
    const kind = getQuantumResistantKind(scheme, mode)

    expect(kind.curve).toBe(curve)
    expect(isQuantumResistantKind(kind)).toBe(true)
    expect(getAccountKindFromCurve(curve)).toBe(kind)
    expect(kindIdOf(`platform=polkadot&curve=${curve}`)).toBe(kind.id)
  })
})
