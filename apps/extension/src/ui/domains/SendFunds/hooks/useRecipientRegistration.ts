import type { Token } from "@talismn/chaindata-provider"
import type { ScaleApi } from "@talismn/sapi"
import { useQuery } from "@tanstack/react-query"
import { getRegistrationDeposit } from "@ui/domains/Account/BittensorRegistration/registerTx"
import { useTranslation } from "react-i18next"

import { isSameDescriptor, type ReceivingRecipient } from "../receivingAddress"

export type RecipientRegistration =
  | { status: "registered" }
  | { status: "unregistered"; deposit: bigint }

type StoredRegistration = { descriptor: Parameters<typeof isSameDescriptor>[0] }

class RecipientRefusedError extends Error {}

const MAX_RETRIES = 3

export const useRecipientRegistration = (
  sapi: ScaleApi | null | undefined,
  recipient: ReceivingRecipient | null | undefined,
  tokenType: Token["type"] | undefined
) => {
  const { t } = useTranslation()

  return useQuery({
    queryKey: ["recipientRegistration", sapi?.id, recipient?.receivingAddress, tokenType],
    queryFn: async (): Promise<RecipientRegistration | null> => {
      if (!sapi || !recipient) return null

      if (tokenType !== "substrate-native")
        throw new RecipientRefusedError(
          t("Only {{symbol}} can be sent to a receiving address", { symbol: "TAO" })
        )

      if (!sapi.hasConstant("HashedAccounts", "RegistrationDeposit"))
        throw new RecipientRefusedError(t("This network doesn't support receiving addresses"))

      const enabled = await sapi.getStorage<boolean | null>(
        "AdminUtils",
        "HashedAccountsEnabled",
        []
      )
      if (!enabled)
        throw new RecipientRefusedError(
          t("This network doesn't accept transfers to receiving addresses right now")
        )

      const record = await sapi.getStorage<StoredRegistration | null>(
        "HashedAccounts",
        recipient.kind === "hashed" ? "Accounts" : "MlDsaAccounts",
        [recipient.address]
      )
      if (!record) return { status: "unregistered", deposit: await getRegistrationDeposit(sapi) }

      if (!isSameDescriptor(record.descriptor, recipient))
        throw new RecipientRefusedError(
          t("This receiving address doesn't match the account registered on the network")
        )
      return { status: "registered" }
    },
    enabled: !!sapi && !!recipient,
    refetchInterval: 12_000,
    retry: (failureCount, error) =>
      !(error instanceof RecipientRefusedError) && failureCount < MAX_RETRIES,
  })
}
