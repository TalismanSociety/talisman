import type { Account } from "@core/domains/keyring/exports"
import type { DotNetwork, EthNetwork } from "@talismn/chaindata-provider"
import { describe, expect, it } from "vitest"

import {
  getPublicAccounts,
  isAccountCompatibleWithNetwork,
  isAccountNameAvailable,
} from "../helpers"

const ASSET_HUB_GENESIS = "0x68d56f15f85d3136970ec16946040bc1752654e906147f7e43e9d539d7c3de2f"
const POLKADOT_GENESIS = "0x91b171bb158e2d3848fa23a9f1c25182fb8e20313b2c1eb49219da7a70ce90c3"

const dotNetwork = (genesisHash: string, id = "polkadot") =>
  ({
    id,
    platform: "polkadot",
    genesisHash,
    account: "*25519",
    hasCheckMetadataHash: true,
  }) as DotNetwork

const ethereum = { platform: "ethereum", id: "1" } as EthNetwork

const vault: Account = {
  type: "signet",
  address: "5F7LiCA6T4DWUDRQyFAWsRqVwxrJEznUtcw4WNnb5fe6snCH",
  name: "AH Debug 2",
  genesisHash: ASSET_HUB_GENESIS,
  url: "https://signet.talisman.xyz",
  createdAt: 0,
}

describe("isAccountCompatibleWithNetwork", () => {
  it("binds a Signet vault to the network of its genesis hash", () => {
    expect(isAccountCompatibleWithNetwork(dotNetwork(ASSET_HUB_GENESIS), vault)).toBe(true)
    expect(isAccountCompatibleWithNetwork(dotNetwork(POLKADOT_GENESIS), vault)).toBe(false)
    expect(isAccountCompatibleWithNetwork(ethereum, vault)).toBe(false)
  })
})

const quantumResistant: Account = {
  type: "keypair",
  curve: "bittensor-mldsa65",
  address: "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d",
  name: "Quantum-resistant",
  createdAt: 0,
}

const substrate: Account = {
  type: "keypair",
  curve: "sr25519",
  address: "5DfhGyQdFobKM8NsWvEeAKk5EQQgYe9AydgJ7rMB6E1EqRzV",
  name: "Substrate",
  createdAt: 1,
}

describe("Bittensor ML-DSA accounts", () => {
  it("are compatible with Bittensor networks only", () => {
    expect(isAccountCompatibleWithNetwork(dotNetwork("0x01", "bittensor"), quantumResistant)).toBe(
      true
    )
    expect(
      isAccountCompatibleWithNetwork(dotNetwork("0x02", "bittensor-testnet"), quantumResistant)
    ).toBe(true)
    expect(isAccountCompatibleWithNetwork(dotNetwork(POLKADOT_GENESIS), quantumResistant)).toBe(
      false
    )
    expect(isAccountCompatibleWithNetwork(ethereum, quantumResistant)).toBe(false)
  })

  it("are not exposed to dapps", () => {
    expect(getPublicAccounts([quantumResistant, substrate]).map((a) => a.address)).toEqual([
      substrate.address,
    ])
  })
})

describe("isAccountNameAvailable", () => {
  const alice = { address: "0xalice", name: "Alice" }
  const accounts = [alice, { address: "0xbob", name: "Bob" }]

  it("rejects a name another account uses, regardless of case and surrounding spaces", () => {
    expect(isAccountNameAvailable(accounts, " bob ", alice)).toBe(false)
    expect(isAccountNameAvailable(accounts, "ALICE")).toBe(false)
  })

  it("accepts a name no account uses", () => {
    expect(isAccountNameAvailable(accounts, "Carol", alice)).toBe(true)
  })

  it("lets an account change the case of its own name", () => {
    expect(isAccountNameAvailable(accounts, "alice", alice)).toBe(true)
  })

  it("lets an account keep a name another account already uses", () => {
    const duplicate = { address: "0xother", name: "Bob" }
    expect(isAccountNameAvailable([...accounts, duplicate], "Bob", duplicate)).toBe(true)
  })
})
