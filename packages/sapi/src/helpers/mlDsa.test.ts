import { compact, u128 } from "@polkadot-api/substrate-bindings"
import { getPjsTxHelper } from "@polkadot-api/tx-utils"
import { fromHex, mergeUint8, toHex } from "@polkadot-api/utils"
import { describe, expect, it } from "vitest"
import {
  createRpcStub,
  getMetadata,
  getMlDsaTransactionFixture,
  getTestChain,
} from "../__fixtures__/chains"
import { CUSTOM_SIGNED_EXTENSIONS } from "../customSignedExtensions"
import { getFeeEstimate } from "./getFeeEstimate"
import { createMlDsaTx, getMlDsaFeeEstimateProof } from "./mlDsa"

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

describe("ML-DSA transactions", () => {
  it("assembles the extrinsic that Bittensor testnet accepted", () => {
    expect(toHex(createMlDsaTx(fromHex(fixture.proof), extra, callData))).toBe(
      fixture.signedTransaction
    )
  })

  it("rejects a proof of another length", () => {
    expect(() => createMlDsaTx(new Uint8Array(64), extra, callData)).toThrow("proof length")
  })

  it("estimates the fee with a stand-in proof of the real size and profile", async () => {
    const rpc = createRpcStub(() => FEE_338602)
    const chain = getTestChain("bittensor-testnet", { send: rpc.send, getMlDsaProfile: () => 5 })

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

  it("puts the account, version and profile at the head of the stand-in proof", () => {
    const accountId = new Uint8Array(32).fill(9)

    expect(getMlDsaFeeEstimateProof(accountId, 4).subarray(0, 34)).toEqual(
      Uint8Array.of(...accountId, 2, 4)
    )
  })
})
