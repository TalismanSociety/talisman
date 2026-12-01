import type { SignerPayloadJSON } from "@core/domains/signing/types"
import type { WalletTransactionInfo } from "@core/domains/transactions/types"
import type { EthNetworkId, SolNetworkId } from "@talismn/chaindata-provider"
import type { ScaleApiSubmitMode } from "@talismn/sapi"
import type { SolTransaction } from "@talismn/solana"
import type { PayloadLockListener } from "@ui/hooks/useReportPayloadLock"
import type { TransactionRequest } from "viem"

export type TxSubmitButtonTransactionDot = {
  platform: "polkadot"
  payload: SignerPayloadJSON
  txInfo?: WalletTransactionInfo
  txMetadata?: Uint8Array | `0x${string}`
  /** how the wallet submits it, "default" when absent */
  mode?: ScaleApiSubmitMode
}

export type TxSubmitButtonTransactionEth = {
  platform: "ethereum"
  networkId: EthNetworkId
  payload: TransactionRequest
  txInfo?: WalletTransactionInfo
}

export type TxSubmitButtonTransactionSol = {
  platform: "solana"
  networkId: SolNetworkId
  payload: SolTransaction
  txInfo?: WalletTransactionInfo
  /**
   * sign with the latest blockhash in place of the payload's, for a transaction built when its
   * confirm screen opened, which may have waited there longer than a blockhash lasts. Only for a
   * transaction the wallet signs alone: a new blockhash drops any signature it already holds.
   */
  withLatestBlockhash?: true
}

export type TxSubmitButtonTransaction =
  | TxSubmitButtonTransactionDot
  | TxSubmitButtonTransactionEth
  | TxSubmitButtonTransactionSol

type TransactionPlatform = TxSubmitButtonTransaction["platform"]

export type TxSubmitButtonProps<
  P extends TransactionPlatform | undefined = undefined,
  Tx = P extends "polkadot"
    ? TxSubmitButtonTransactionDot
    : P extends "ethereum"
      ? TxSubmitButtonTransactionEth
      : P extends "solana"
        ? TxSubmitButtonTransactionSol
        : TxSubmitButtonTransaction | null | undefined,
> = {
  tx: Tx
  containerId?: string
  label?: string
  className?: string
  disabled?: boolean
  isProcessing?: boolean
  /** false for an intermediate step, such as a token approval */
  isFinalStep?: boolean
  /**
   *
   * @param txId hash for polkadot and ethereum, signature for solana
   * @returns
   */
  onSubmit: (txId: string) => void
  onError?: (cause: unknown) => void
  /** true while a hardware or QR signer holds the payload */
  onPayloadLockChange?: PayloadLockListener
}
