import type { SignerPayloadJSON } from "@core/types/pjsInterop"
import { type ScaleApi, toPjsHex } from "@talismn/sapi"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useGetFeeEstimate } from "@ui/domains/Staking/shared/useGetFeeEstimate"

// MEV Shield encryption overhead:
// 16 (keyHash) + 2 (kemLen) + 1088 (kemCt) + 24 (nonce) + 16 (AEAD tag)
const MEV_SHIELD_ENCRYPTION_OVERHEAD = 1146

/**
 * The outer MEV Shield wrapper transaction (`MevShield.submit_encrypted`) of an inner payload,
 * with a dummy ciphertext of the size the inner one encrypts to, so the on-chain weight
 * calculation is realistic.
 */
const getMevShieldOuterPayload = async (
  sapi: ScaleApi,
  address: string,
  innerPayload: SignerPayloadJSON
) => {
  // the wallet signs the inner transaction at the next nonce, behind the outer one
  const signedInnerPayload = { ...innerPayload, nonce: toPjsHex(BigInt(innerPayload.nonce) + 1n) }
  const ciphertextSize =
    MEV_SHIELD_ENCRYPTION_OVERHEAD + (await sapi.getSignedTransactionLength(signedInnerPayload))

  const { payload } = await sapi.getExtrinsicPayload(
    "MevShield",
    "submit_encrypted",
    { ciphertext: new Uint8Array(ciphertextSize) },
    { address }
  )
  return payload
}

/** The network fee of the MEV Shield wrapper, which the signer pays on top of the inner transaction's */
export const getMevShieldFeeEstimate = async (
  sapi: ScaleApi,
  address: string,
  innerPayload: SignerPayloadJSON
) => sapi.getFeeEstimate(await getMevShieldOuterPayload(sapi, address, innerPayload))

export const useMevShieldFeeEstimate = ({
  sapi,
  address,
  innerFeeEstimatePayload,
  enabled,
}: {
  sapi: ScaleApi | undefined | null
  address: string | null
  innerFeeEstimatePayload: SignerPayloadJSON | undefined
  enabled: boolean
}) => {
  const { data: outerPayload } = useQuery({
    queryKey: [
      "mevShieldOuterPayload",
      sapi?.id,
      address,
      innerFeeEstimatePayload?.method,
      innerFeeEstimatePayload?.nonce,
    ],
    queryFn: () =>
      sapi && address && innerFeeEstimatePayload
        ? getMevShieldOuterPayload(sapi, address, innerFeeEstimatePayload)
        : null,
    enabled: enabled && !!sapi && !!address && !!innerFeeEstimatePayload,
    placeholderData: keepPreviousData,
  })

  return useGetFeeEstimate({ sapi, payload: outerPayload ?? undefined })
}
