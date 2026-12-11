import type { ReceivingRecipient } from "./receivingAddress"

export type SendFundsTransactionProps = {
  tokenId: string | undefined
  from: string | undefined
  to: string | undefined
  receivingRecipient?: ReceivingRecipient | null
  value: string | undefined
  sendMax: boolean
  allowReap: boolean
  isLocked: boolean
}
