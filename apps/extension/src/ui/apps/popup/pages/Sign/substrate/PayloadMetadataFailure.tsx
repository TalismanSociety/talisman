import { classifyError } from "@common/analytics/errorCategory"
import type { SubstrateSigningRequest } from "@core/domains/signing/types"
import { isJsonPayload } from "@core/util/isJsonPayload"
import { CloudOffIcon, RefreshCwIcon, XCircleIcon } from "@talismn/icons"
import { hexToNumber } from "@talismn/util"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { api } from "@ui/api"
import { PopupFooter, PopupHeader, PopupLayout } from "@ui/apps/popup/Layout/PopupLayout"
import { AppPill } from "@ui/components/AppPill"
import { Button } from "@ui/components/Button"
import { PayloadMetadataUnavailableError } from "@ui/domains/Sign/hooks/useSubstratePayloadMetadata"
import { useAnySigningRequest } from "@ui/domains/Sign/SignRequestContext/useAnySigningRequest"
import { useErrorShown } from "@ui/hooks/analytics/errorShown"
import { useNetworkByGenesisHash } from "@ui/state/chaindata"
import type { TFunction } from "i18next"
import type { FC } from "react"
import { useTranslation } from "react-i18next"

import { SignNetworkLogo } from "../SignNetworkLogo"

type FailureKind = "unavailable" | "runtime_mismatch" | "invalid"

const getFailureKind = (error: unknown): FailureKind => {
  if (!(error instanceof PayloadMetadataUnavailableError)) return "invalid"
  return classifyError(error) === "runtime_mismatch" ? "runtime_mismatch" : "unavailable"
}

const FAILURE_ICONS = {
  unavailable: CloudOffIcon,
  runtime_mismatch: RefreshCwIcon,
  invalid: XCircleIcon,
} as const

const getFailureCopy = (t: TFunction, kind: FailureKind, network: string) => {
  switch (kind) {
    case "unavailable":
      return {
        title: t("Couldn't load {{network}} metadata", { network }),
        body: t(
          "Talisman needs this metadata to check what this transaction does before you sign it. Try again in a moment."
        ),
      }
    case "runtime_mismatch":
      return {
        title: t("This transaction is for another version of {{network}}", { network }),
        body: t(
          "This happens around network upgrades. Try again to check the network version. If it still differs, cancel, reload the dApp and send a new request."
        ),
      }
    case "invalid":
      return {
        title: t("Couldn't prepare this transaction"),
        body: t(
          "Talisman can't show you what this transaction does, so you can't sign it. Cancel the request."
        ),
      }
  }
}

const NetworkVersions: FC<{
  networkId: string
  expectedSpecVersion: number
  failureCount: number
}> = ({ networkId, expectedSpecVersion, failureCount }) => {
  const { t } = useTranslation()
  const { data, isError } = useQuery({
    queryKey: ["PayloadMetadataFailure", "state_getRuntimeVersion", networkId, failureCount],
    queryFn: () => api.subSend<{ specVersion: number }>(networkId, "state_getRuntimeVersion", []),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: false,
  })

  return (
    <dl className="m-0 mt-12 w-full max-w-[34ch] divide-y divide-grey-800 rounded-sm bg-grey-850 text-sm">
      <div className="flex items-center justify-between gap-8 px-8 py-6">
        <dt className="text-body-secondary">{t("Expected network version")}</dt>
        <dd className="m-0 text-body tabular-nums">{expectedSpecVersion}</dd>
      </div>
      <div className="flex items-center justify-between gap-8 px-8 py-6">
        <dt className="text-body-secondary">{t("Current network version")}</dt>
        <dd className="m-0 text-body tabular-nums">
          {data ? (
            data.specVersion
          ) : isError ? (
            t("Unknown")
          ) : (
            <span className="inline-block h-[1em] w-[7ch] animate-pulse rounded-xs bg-grey-700 align-middle" />
          )}
        </dd>
      </div>
    </dl>
  )
}

export const PayloadMetadataFailure: FC<{
  signingRequest: SubstrateSigningRequest
  error: unknown
  failureCount: number
  isRetrying: boolean
  onRetry: () => void
}> = ({ signingRequest, error, failureCount, isRetrying, onRetry }) => {
  const { t } = useTranslation()
  const { payload } = signingRequest.request
  const network = useNetworkByGenesisHash(isJsonPayload(payload) ? payload.genesisHash : null)
  const { reject } = useAnySigningRequest({
    currentRequest: signingRequest,
    approveSignFn: api.approveSign,
    cancelSignFn: api.cancelSignRequest,
  })
  const kind = getFailureKind(error)
  const Icon = FAILURE_ICONS[kind]
  const { title, body } = getFailureCopy(t, kind, network?.name ?? t("this network"))

  useErrorShown({
    shown: !isRetrying && String(failureCount),
    surface: "screen",
    category: classifyError(error),
  })

  return (
    <PopupLayout>
      <PopupHeader right={<SignNetworkLogo network={network} />}>
        <AppPill url={signingRequest.url} />
      </PopupHeader>
      <div className="flex grow flex-col items-center justify-center px-12 pb-12 text-center">
        <div className="mb-8 flex size-24 items-center justify-center rounded-full bg-grey-800">
          <Icon className="text-[28px] text-alert-warn" />
        </div>
        <h1 className="m-0 max-w-[28ch] font-bold text-body text-lg leading-base">{title}</h1>
        <p className="mt-6 max-w-[34ch] text-body-secondary text-sm leading-paragraph">{body}</p>
        {kind === "runtime_mismatch" && network && isJsonPayload(payload) && (
          <NetworkVersions
            networkId={network.id}
            expectedSpecVersion={hexToNumber(payload.specVersion)}
            failureCount={failureCount}
          />
        )}
      </div>
      <PopupFooter>
        {kind === "invalid" ? (
          <Button fullWidth onClick={reject}>
            {t("Cancel")}
          </Button>
        ) : (
          <div className="grid w-full grid-cols-2 gap-12">
            <Button onClick={reject}>{t("Cancel")}</Button>
            <Button primary processing={isRetrying} onClick={onRetry}>
              {t("Try again")}
            </Button>
          </div>
        )}
      </PopupFooter>
    </PopupLayout>
  )
}
