import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import {
  encodeAddressSs58,
  getFixedBittensorPqAccountId,
  type KeypairCurve,
  verifyBittensorPqTransaction,
} from "@talismn/crypto"
import {
  BITTENSOR_PQ_SIGNATURE_PLACEHOLDER,
  CUSTOM_SIGNED_EXTENSIONS,
  getBittensorPqProofLength,
  getPjsTxHelper,
} from "@talismn/sapi"
import { assert, hexToU8a, u8aConcat, u8aToHex } from "@talismn/util"
import { describe, expect, it } from "vitest"

import type { SignerPayloadJSON } from "../../types/pjsInterop"
import { getSignedExtrinsicHash, signPjsPayload } from "./signPjsPayload"

/**
 * End-to-end signing parity against polkadot-js reference outputs.
 *
 * Fixtures were generated ONCE with @polkadot/{types,keyring,util-crypto} 16.5.6/14.0.3
 * against the committed metadata blobs (see tests/fixtures/pjs-signing-parity.json):
 * for each case, pjs's `ExtrinsicPayload.sign(pair)` + `Extrinsic.addSignature` produced
 * the reference signature, signed transaction and hash. Deterministic curves only
 * (sr25519 is covered by a sign+verify round-trip in Extension.spec and @talismn/crypto).
 * Coverage includes CheckMetadataHash mode=1 (polkadot) and ChargeAssetTxPayment assetId
 * + unknown Option-typed extensions (assethub, StorageWeightReclaim/EthSetOrigin).
 *
 * CheckSpecVersion/CheckTxVersion encode the metadata's System.Version constant (matching
 * upstream tx-utils), so each payload's declared specVersion/transactionVersion is set to that
 * same constant — pjs and our output agree only when they match.
 */

type ParityFixture = {
  name: string
  chain: "polkadot" | "moonbeam" | "assethub"
  curve: KeypairCurve
  secretKey: `0x${string}`
  payload: SignerPayloadJSON
  signature: `0x${string}`
  signedTransaction: `0x${string}`
  hash: `0x${string}`
  signingInput: `0x${string}`
}

const fixturesDir = path.resolve(__dirname, "../../../../tests/fixtures")

const FIXTURES = JSON.parse(
  readFileSync(path.join(fixturesDir, "pjs-signing-parity.json"), "utf8")
) as ParityFixture[]

const METADATA: Record<ParityFixture["chain"], `0x${string}`> = {
  polkadot: `0x${gunzipSync(readFileSync(path.join(fixturesDir, "polkadot-metadata-v15.scale.gz"))).toString("hex")}`,
  moonbeam: `0x${gunzipSync(readFileSync(path.join(fixturesDir, "moonbeam-metadata-v15.scale.gz"))).toString("hex")}`,
  assethub: `0x${gunzipSync(readFileSync(path.join(fixturesDir, "assethub-metadata-v15.scale.gz"))).toString("hex")}`,
}

describe("signPjsPayload (polkadot-js parity fixtures)", () => {
  for (const fixture of FIXTURES) {
    it(fixture.name, async () => {
      const result = await signPjsPayload(
        METADATA[fixture.chain],
        fixture.payload,
        hexToU8a(fixture.secretKey),
        fixture.curve
      )

      expect(result.signature).toBe(fixture.signature)
      expect(result.signedTransaction).toBe(fixture.signedTransaction)
      expect(getSignedExtrinsicHash(result.signedTransactionBytes)).toBe(fixture.hash)
    })
  }
})

describe("signPjsPayload (Bittensor quantum-resistant accounts)", () => {
  const otherAccountTransfer = JSON.parse(
    readFileSync(path.join(fixturesDir, "bittensor-mldsa-transaction.json"), "utf8")
  ) as { payload: SignerPayloadJSON; signedTransaction: `0x${string}` }
  const masterTransfer = {
    ...otherAccountTransfer.payload,
    address: "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d",
  }
  const metadata =
    `0x${gunzipSync(readFileSync(path.join(fixturesDir, "bittensor-testnet-metadata-v15.scale.gz"))).toString("hex")}` as const
  const master = new Uint8Array(32).fill(7)
  const masterAccountId = hexToU8a(
    "0xaa4018475de4922453c911cc9b469f6c5b0c85135e77a3db98d8f6fe325064ef"
  )
  const PROOF_START = 6
  const PROOF_END = PROOF_START + getBittensorPqProofLength(5)

  it("puts a proof of the account over the whole unhashed payload in the signer field", async () => {
    const result = await signPjsPayload(metadata, masterTransfer, master, "bittensor-mldsa65")

    const signed = result.signedTransactionBytes
    const reference = hexToU8a(otherAccountTransfer.signedTransaction)
    const proof = signed.subarray(PROOF_START, PROOF_END)
    const { callData, extra, additionalSigned } = getPjsTxHelper(
      metadata,
      CUSTOM_SIGNED_EXTENSIONS
    )(masterTransfer)

    expect(signed.length).toBe(reference.length)
    expect(signed.subarray(0, PROOF_START)).toEqual(reference.subarray(0, PROOF_START))
    expect(signed.subarray(PROOF_END)).toEqual(reference.subarray(PROOF_END))
    expect(proof.subarray(0, 32)).toEqual(masterAccountId)
    expect(verifyBittensorPqTransaction(proof, u8aConcat(callData, extra, additionalSigned))).toBe(
      true
    )
    expect(result.signature).toBe(u8aToHex(BITTENSOR_PQ_SIGNATURE_PLACEHOLDER))
    expect(result.signedTransaction).toBe(u8aToHex(signed))
  })

  it("refuses to sign a payload for another account", async () => {
    await expect(
      signPjsPayload(metadata, otherAccountTransfer.payload, master, "bittensor-mldsa65")
    ).rejects.toThrow("The key does not belong to the signing account")
  })

  it("refuses to sign for a runtime without quantum-resistant accounts", async () => {
    const polkadotTransfer = FIXTURES.find(({ chain }) => chain === "polkadot")
    assert(polkadotTransfer, "Missing polkadot fixture")

    await expect(
      signPjsPayload(METADATA.polkadot, polkadotTransfer.payload, master, "bittensor-mldsa65")
    ).rejects.toThrow("This network does not accept quantum-resistant accounts")
  })

  it("frames a Falcon-512 proof the same way, sized for its profile", async () => {
    const falconTransfer = {
      ...otherAccountTransfer.payload,
      address: encodeAddressSs58(getFixedBittensorPqAccountId(7, master)),
    }
    const result = await signPjsPayload(metadata, falconTransfer, master, "bittensor-falcon512")

    const proofEnd = PROOF_START + getBittensorPqProofLength(7)
    const proof = result.signedTransactionBytes.subarray(PROOF_START, proofEnd)
    const { callData, extra, additionalSigned } = getPjsTxHelper(
      metadata,
      CUSTOM_SIGNED_EXTENSIONS
    )(falconTransfer)

    expect(proof[33]).toBe(7)
    expect(verifyBittensorPqTransaction(proof, u8aConcat(callData, extra, additionalSigned))).toBe(
      true
    )
    expect(result.signedTransactionBytes.subarray(proofEnd, proofEnd + 65)).toEqual(
      BITTENSOR_PQ_SIGNATURE_PLACEHOLDER
    )
  })
})
