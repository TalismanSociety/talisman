import { log } from "@common/log"
import { isAccountOwned, isAccountPlatformSolana } from "@core/domains/keyring/exports"
import {
  parseTransactionInfo,
  type SolTransaction,
  serializeTransaction,
  setTransactionBlockhash,
} from "@talismn/solana"
import { getErrorMessage } from "@talismn/util"
import { api } from "@ui/api"
import { notify } from "@ui/components/Notifications"
import { useReportPayloadLock } from "@ui/hooks/useReportPayloadLock"
import { useAccountByAddress } from "@ui/state/accounts"
import { cn } from "@ui/util/cn"
import { getFrontEndSolanaRpc } from "@ui/util/solana/useSolanaRpc"
import { type FC, useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { SignApproveButton } from "../SignApproveButton"
import { SignLedgerSolana, type SolSignOutput, type SolSignPayload } from "../SignLedgerSolana"
import { TxSubmitButtonFallback } from "./TxSubmitButtonFallback"
import type { TxSubmitButtonProps } from "./types"

/** the transaction to sign: as built, or with the latest blockhash when the caller asks for it */
const toSign = async ({
  payload,
  networkId,
  withLatestBlockhash,
}: TxSubmitButtonProps<"solana">["tx"]): Promise<SolTransaction> => {
  if (!withLatestBlockhash) return payload
  const rpc = getFrontEndSolanaRpc(networkId)
  if (!rpc) throw new Error("No connection available")
  const { value } = await rpc.getLatestBlockhash().send()
  return setTransactionBlockhash(payload, value.blockhash)
}

export const TxSubmitButtonSol: FC<TxSubmitButtonProps<"solana">> = ({
  tx,
  containerId,
  label,
  className,
  onSubmit,
  onError,
  onPayloadLockChange,
}) => {
  const { t } = useTranslation()
  const reportPayloadLock = useReportPayloadLock(onPayloadLockChange)
  // fee payer == first signer, equivalent to both legacy/versioned branches of the old code
  const address = useMemo(() => parseTransactionInfo(tx.payload).feePayer, [tx.payload])
  const account = useAccountByAddress(address)

  const handleLedgerSignature = useCallback(
    async (output: SolSignOutput) => {
      try {
        if (output.type !== "transaction") throw new Error("Unexpected output from Ledger signing")

        const submitted = await api.solSubmit(
          tx.networkId,
          serializeTransaction(output.transaction),
          tx.txInfo
        )

        onSubmit(submitted.signature)
      } catch (cause) {
        log.error("Failed to submit tx", { cause, tx })
        notify({
          title: `Failed to submit`,
          type: "error",
          subtitle: getErrorMessage(cause, t("Unknown error")),
          cause,
        })
        onError?.(cause)
      }
    },
    [onSubmit, onError, tx, t]
  )

  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmitClick = useCallback(async () => {
    setIsSubmitting(true)
    try {
      const serialized = serializeTransaction(await toSign(tx))
      if (!serialized) throw new Error("Failed to serialize transaction request")

      const { signature } = await api.solSubmit(tx.networkId, serialized, tx.txInfo)

      onSubmit(signature)
    } catch (cause) {
      log.error("Failed to submit tx", { cause, tx })
      notify({
        title: `Failed to submit`,
        type: "error",
        subtitle: getErrorMessage(cause, t("Unknown error")),
        cause,
      })
      onError?.(cause)
    } finally {
      setIsSubmitting(false)
    }
  }, [onSubmit, onError, tx, t])

  const payload = useMemo<SolSignPayload>(() => {
    return { type: "transaction", transaction: tx.payload }
  }, [tx.payload])
  const preparePayload = useCallback(
    async (): Promise<SolSignPayload> => ({ type: "transaction", transaction: await toSign(tx) }),
    [tx]
  )

  if (!isAccountPlatformSolana(account) || !isAccountOwned(account))
    return <TxSubmitButtonFallback label={label} className={className} />

  switch (account.type) {
    case "ledger-solana":
      return (
        <SignLedgerSolana
          account={account}
          payload={payload}
          preparePayload={tx.withLatestBlockhash ? preparePayload : undefined}
          className={className}
          containerId={containerId}
          onSigned={handleLedgerSignature}
          onSentToDevice={reportPayloadLock}
        />
      )
    default:
      return (
        <SignApproveButton
          processing={isSubmitting}
          onClick={handleSubmitClick}
          className={cn("w-full", className)}
          primary
        >
          {label ?? t("Approve")}
        </SignApproveButton>
      )
  }
}
