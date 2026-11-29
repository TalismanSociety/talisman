import { classifyError, type ErrorCategory } from "@common/analytics/errorCategory"
import type { SubstrateSigningRequest } from "@core/domains/signing/types"
import { isJsonPayload } from "@core/util/isJsonPayload"
import { api } from "@ui/api"
import {
  PopupContent,
  PopupFooter,
  PopupHeader,
  PopupLayout,
} from "@ui/apps/popup/Layout/PopupLayout"
import { AppPill } from "@ui/components/AppPill"
import { Button } from "@ui/components/Button"
import { SignAlertMessage } from "@ui/domains/Sign/SignAlertMessage"
import { useAnySigningRequest } from "@ui/domains/Sign/SignRequestContext/useAnySigningRequest"
import { useNetworkByGenesisHash } from "@ui/state/chaindata"
import type { TFunction } from "i18next"
import type { FC } from "react"
import { useTranslation } from "react-i18next"

import { SignNetworkLogo } from "../SignNetworkLogo"

const failureMessage = (t: TFunction, category: ErrorCategory, network: string | undefined) => {
  switch (category) {
    case "runtime_mismatch":
      return t(
        "This transaction was built for a different version of {{network}} than the one Talisman sees. Reload the dApp and try again.",
        { network }
      )
    case "timeout":
    case "rpc":
      return t(
        "Talisman couldn't reach {{network}} to load its metadata. Cancel, then send the request again from the dApp.",
        { network }
      )
    default:
      return t("Talisman couldn't prepare this transaction for signing.")
  }
}

export const PayloadMetadataFailure: FC<{
  signingRequest: SubstrateSigningRequest
  error: unknown
}> = ({ signingRequest, error }) => {
  const { t } = useTranslation()
  const { payload } = signingRequest.request
  const network = useNetworkByGenesisHash(isJsonPayload(payload) ? payload.genesisHash : null)
  const { reject } = useAnySigningRequest({
    currentRequest: signingRequest,
    approveSignFn: api.approveSign,
    cancelSignFn: api.cancelSignRequest,
  })
  const errorCategory = classifyError(error)

  return (
    <PopupLayout>
      <PopupHeader right={<SignNetworkLogo network={network} />}>
        <AppPill url={signingRequest.url} />
      </PopupHeader>
      <PopupContent />
      <PopupFooter className="flex flex-col gap-8">
        <SignAlertMessage type="error" errorCategory={errorCategory}>
          {failureMessage(t, errorCategory, network?.name)}
        </SignAlertMessage>
        <Button className="w-full" onClick={reject}>
          {t("Cancel")}
        </Button>
      </PopupFooter>
    </PopupLayout>
  )
}
