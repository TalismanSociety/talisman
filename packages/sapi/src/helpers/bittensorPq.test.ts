import { compact, u64, u128 } from "@polkadot-api/substrate-bindings"
import { getPjsTxHelper } from "@polkadot-api/tx-utils"
import { fromHex, mergeUint8, toHex } from "@polkadot-api/utils"
import { describe, expect, it } from "vitest"
import {
  createRpcStub,
  getMetadata,
  getMlDsaTransactionFixture,
  getTestChain,
  TOKENS,
} from "../__fixtures__/chains"
import { CUSTOM_SIGNED_EXTENSIONS } from "../customSignedExtensions"
import { getScaleApi } from "../sapi"
import {
  type BittensorPqProfile,
  createBittensorPqTx,
  getBittensorPqFeeEstimateProof,
} from "./bittensorPq"
import { getFeeEstimate } from "./getFeeEstimate"

const fixture = getMlDsaTransactionFixture()
const { callData, extra } = getPjsTxHelper(
  getMetadata("bittensor-testnet"),
  CUSTOM_SIGNED_EXTENSIONS
)(fixture.payload)

const DISPATCH_CLASS_NORMAL = 0
const FEE_338602 = toHex(
  mergeUint8([
    compact.enc(1000),
    compact.enc(0),
    Uint8Array.of(DISPATCH_CLASS_NORMAL),
    u128.enc(338_602n),
  ])
)

describe("post-quantum transactions", () => {
  it("assembles the extrinsic that Bittensor testnet accepted", () => {
    expect(toHex(createBittensorPqTx(fromHex(fixture.proof), extra, callData))).toBe(
      fixture.signedTransaction
    )
  })

  it("rejects a proof of another length", () => {
    expect(() => createBittensorPqTx(new Uint8Array(64), extra, callData)).toThrow("proof length")
  })

  it("estimates the fee with a stand-in proof of the real size and profile", async () => {
    const rpc = createRpcStub(() => FEE_338602)
    const chain = getTestChain("bittensor-testnet", {
      send: rpc.send,
      getBittensorPqProfile: () => 5,
    })

    expect(await getFeeEstimate(chain, fixture.payload)).toBe(338_602n)

    const [, args] = rpc.calls[0]!.params as [string, string]
    const estimated = fromHex(args.slice(0, -8))
    const accepted = fromHex(fixture.signedTransaction)
    const proofStart = 6
    const keyStart = proofStart + 34
    const signatureEnd = proofStart + 5367
    expect(estimated.length).toBe(accepted.length)
    expect(estimated.subarray(0, keyStart)).toEqual(accepted.subarray(0, keyStart))
    expect(estimated.subarray(signatureEnd)).toEqual(accepted.subarray(signatureEnd))
  })

  describe("key generation of the stand-in proof", () => {
    const GENERATION_START = 6 + 34
    const registrations = getTestChain("bittensor-testnet").builder.buildStorage(
      "HashedAccounts",
      "MlDsaAccounts"
    )
    const registrationKey = registrations.keys.enc(fixture.payload.address)
    const registration = (generation: bigint) =>
      toHex(
        registrations.value.enc({
          descriptor: {
            version: 2,
            algorithm: 4,
            initial_commitment: toHex(new Uint8Array(64).fill(1)),
          },
          generation,
          commitment: toHex(new Uint8Array(64).fill(2)),
        })
      )

    const estimateGeneration = async (
      profile: BittensorPqProfile,
      storedRegistration: string | null
    ) => {
      const rpc = createRpcStub((method, params) => {
        if (method !== "state_getStorage") return FEE_338602
        expect(params[0]).toBe(registrationKey)
        return storedRegistration
      })
      const chain = getTestChain("bittensor-testnet", {
        send: rpc.send,
        getBittensorPqProfile: () => profile,
      })

      await getFeeEstimate(chain, fixture.payload)

      const queryInfo = rpc.calls.find((call) => call.method === "state_call")!
      const [, args] = queryInfo.params as [string, string]
      const estimated = fromHex(args.slice(0, -8))
      return {
        generation: u64.dec(estimated.slice(GENERATION_START, GENERATION_START + 8)),
        storageReads: rpc.calls.filter((call) => call.method === "state_getStorage").length,
      }
    }

    it.each([4, 6, 8] as const)(
      "uses the generation a registered profile %i account signs with next",
      async (profile) => {
        expect(await estimateGeneration(profile, registration(12n))).toEqual({
          generation: 12n,
          storageReads: 1,
        })
      }
    )

    it("uses generation 0 for a rotating account that is not registered yet", async () => {
      expect(await estimateGeneration(4, null)).toEqual({ generation: 0n, storageReads: 1 })
    })

    it.each([5, 7, 9] as const)(
      "does not read a registration for a fixed-key profile %i account",
      async (profile) => {
        expect(await estimateGeneration(profile, registration(12n))).toEqual({
          generation: 0n,
          storageReads: 0,
        })
      }
    )

    it("measures a rotating account's transaction length without calling the chain", async () => {
      const rpc = createRpcStub(() => {
        throw new Error("Unexpected rpc call")
      })
      const sapi = getScaleApi(
        { chainId: "bittensor-testnet", send: rpc.send, getBittensorPqProfile: () => 4 },
        getMetadata("bittensor-testnet"),
        TOKENS["bittensor-testnet"]
      )

      expect(await sapi.getSignedTransactionLength(fixture.payload)).toBe(
        fromHex(fixture.signedTransaction).length
      )
      expect(rpc.calls).toEqual([])
    })
  })

  it("puts the account, version and profile at the head of the stand-in proof", () => {
    const accountId = new Uint8Array(32).fill(9)

    expect(getBittensorPqFeeEstimateProof(accountId, 4).subarray(0, 34)).toEqual(
      Uint8Array.of(...accountId, 2, 4)
    )
  })

  it.each([
    [4, 5367],
    [5, 5367],
    [6, 1669],
    [7, 1669],
    [8, 3179],
    [9, 3179],
  ] as const)(
    "sizes the profile %i stand-in proof like subtensor's proof_len (%i bytes)",
    (profile, length) => {
      const proof = getBittensorPqFeeEstimateProof(new Uint8Array(32), profile)

      expect(proof.length).toBe(length)
      expect(() => createBittensorPqTx(proof, extra, callData)).not.toThrow()
    }
  )
})
