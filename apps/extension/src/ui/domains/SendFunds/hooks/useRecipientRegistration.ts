import type { ScaleApi } from "@talismn/sapi"
import { useQuery } from "@tanstack/react-query"
import { getRegistrationDeposit } from "@ui/domains/Account/BittensorRegistration/registerTx"
import { useTranslation } from "react-i18next"

import { isSameDescriptor, type ReceivingRecipient } from "../receivingAddress"

export type RecipientRegistration =
  | { status: "registered" }
  | { status: "unregistered"; deposit: bigint }

type StoredRegistration = { descriptor: Parameters<typeof isSameDescriptor>[0] }

export const useRecipientRegistration = (
  sapi: ScaleApi | null | undefined,
  recipient: ReceivingRecipient | null | undefined
) => {
  const { t } = useTranslation()

  return useQuery({
    queryKey: ["recipientRegistration", sapi?.id, recipient?.receivingAddress],
    queryFn: async (): Promise<RecipientRegistration | null> => {
      if (!sapi || !recipient) return null

      const record = await sapi.getStorage<StoredRegistration | null>(
        "HashedAccounts",
        recipient.kind === "hashed" ? "Accounts" : "MlDsaAccounts",
        [recipient.address]
      )
      if (record) {
        if (!isSameDescriptor(record.descriptor, recipient))
          throw new Error(
            t("This receiving address doesn't match the account registered on the network")
          )
        return { status: "registered" }
      }

      const enabled = await sapi.getStorage<boolean | null>(
        "AdminUtils",
        "HashedAccountsEnabled",
        []
      )
      if (!enabled)
        throw new Error(t("This network doesn't accept new account registrations right now"))

      return { status: "unregistered", deposit: await getRegistrationDeposit(sapi) }
    },
    enabled: !!sapi && !!recipient,
    refetchInterval: 12_000,
  })
}
