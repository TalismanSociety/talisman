import type {
  KnownSigningRequestIdOnly,
  SubstrateSigningRequest,
} from "@core/domains/signing/types"
import { isJsonPayload } from "@core/util/isJsonPayload"
import { SuspenseTracker } from "@ui/components/SuspenseTracker"
import { useSubstratePayloadMetadata } from "@ui/domains/Sign/hooks/useSubstratePayloadMetadata"
import { PolkadotSigningRequestProvider } from "@ui/domains/Sign/SignRequestContext"
import { useRequest } from "@ui/state/requests"
import { Suspense, useEffect, useMemo, useState } from "react"
import { useParams } from "react-router-dom"

import { SignPopupShimmer } from "../SignPopupShimmer"
import { PolkadotSignMessageRequest } from "./Message"
import { PayloadMetadataFailure } from "./PayloadMetadataFailure"
import { PolkadotSignTransactionRequest } from "./Transaction"

const PayloadMetadataGate = ({ signingRequest }: { signingRequest: SubstrateSigningRequest }) => {
  const { payload } = signingRequest.request
  const { data, error, isError, errorUpdateCount, fetchStatus, refetch } =
    useSubstratePayloadMetadata(isJsonPayload(payload) ? payload : null)
  const [retriedFailure, setRetriedFailure] = useState<{ error: unknown } | null>(null)

  if (data !== undefined)
    return (
      <PolkadotSigningRequestProvider signingRequest={signingRequest}>
        <PolkadotSignTransactionRequest />
      </PolkadotSigningRequestProvider>
    )

  const failure = isError ? { error } : retriedFailure
  if (failure)
    return (
      <PayloadMetadataFailure
        signingRequest={signingRequest}
        error={failure.error}
        failureCount={errorUpdateCount}
        isRetrying={fetchStatus !== "idle"}
        onRetry={() => {
          setRetriedFailure(failure)
          refetch()
        }}
      />
    )

  return <SignPopupShimmer />
}

export const SubstrateSignRequest = () => {
  const { id } = useParams() as KnownSigningRequestIdOnly<"substrate-sign">
  const signingRequest = useRequest(id)

  useEffect(() => {
    if (!signingRequest) window.close()
  }, [signingRequest])

  const payloadType = useMemo(() => {
    const payload = signingRequest?.request?.payload
    if (!payload) return "unknown"
    return isJsonPayload(payload) ? "transaction" : "message"
  }, [signingRequest?.request?.payload])

  if (!signingRequest) return null

  switch (payloadType) {
    case "transaction":
      return (
        <Suspense
          fallback={
            <>
              <SignPopupShimmer />
              <SuspenseTracker name="SubstrateSignRequest" />
            </>
          }
        >
          <PayloadMetadataGate signingRequest={signingRequest} />
        </Suspense>
      )

    case "message":
      return (
        <PolkadotSigningRequestProvider signingRequest={signingRequest}>
          <PolkadotSignMessageRequest />
        </PolkadotSigningRequestProvider>
      )
    default:
      throw new Error("Unknown signing request type")
  }
}
