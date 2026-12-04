import { type RecipientSource, SEND_ENTRIES, type SendEntry } from "@common/analytics/funds"
import type { Address } from "@core/types/base"
import type { TokenId } from "@talismn/chaindata-provider"
import { parseReceivingAddress } from "@ui/domains/SendFunds/receivingAddress"
import { useTokensMap } from "@ui/state/chaindata"
import { provideContext } from "@ui/util/provideContext"
import { useCallback, useMemo, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"

type SendFundsWizardParams = {
  from: Address
  to: Address
  tokenId: TokenId
  amount: string // planck
  allowReap: boolean
  sendMax: boolean
}

const STRING_PROPS = ["from", "to", "tokenId", "amount"]
const BOOL_PROPS = ["allowReap", "sendMax"]

export type SendFundsWizardPage = "from" | "to" | "token" | "amount" | "confirm"

const entryOf = (value: string | null): SendEntry =>
  SEND_ENTRIES.find((entry) => entry === value) ?? "unknown"

const useSendFundsWizardProvider = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const allTokensMap = useTokensMap()

  const [entry] = useState(() => entryOf(searchParams.get("entry")))
  const [recipientSource, setRecipientSource] = useState<RecipientSource>(() =>
    searchParams.has("to") ? "prefilled" : "unknown"
  )

  const { from, rawTo, tokenId, tokenIds, amount, allowReap, sendMax } = useMemo(
    () => ({
      from: searchParams.get("from") ?? undefined,
      rawTo: searchParams.get("to") ?? undefined,
      tokenId: searchParams.get("tokenId") ?? undefined,
      tokenIds: searchParams.getAll("tokenIds"),
      amount: searchParams.get("amount") ?? undefined,
      allowReap: searchParams.get("allowReap") !== null,
      sendMax: searchParams.get("sendMax") !== null,
    }),
    [searchParams]
  )
  const receivingRecipient = useMemo(() => parseReceivingAddress(rawTo), [rawTo])
  const to = receivingRecipient?.address ?? rawTo

  const set = useCallback(
    <T extends keyof SendFundsWizardParams>(
      key: T,
      value: SendFundsWizardParams[T],
      goToNextPage = false
    ) => {
      // reset amount if token changes, as decimals may be totally different
      if (key === "tokenId" && value !== searchParams.get("tokenId")) {
        searchParams.delete("amount")
        searchParams.delete("sendMax")

        // check network change only if there is a previous token, to handle the case where send funds is initialized only with a from account (in that case token list is filtered)
        if (searchParams.get("tokenId")) {
          // if token's network changes, reset from/to as accounts could be incompatible or network restricted
          const prevToken = allTokensMap[searchParams.get("tokenId") as TokenId]
          const nextToken = allTokensMap[value as TokenId]
          if (prevToken?.networkId !== nextToken?.networkId) {
            searchParams.delete("from")
            searchParams.delete("to")
          }
        }
      }

      if (key === "amount" && value) searchParams.delete("sendMax")
      if (key === "from" && value) searchParams.delete("sendMax")

      // boolean values
      if (BOOL_PROPS.includes(key) && value) searchParams.set(key, "")
      else if (BOOL_PROPS.includes(key) && !value) searchParams.delete(key)
      // string values
      else if (STRING_PROPS.includes(key)) searchParams.set(key, value as string)
      else throw new Error(`Invalid key ${key}`)

      setSearchParams(searchParams, { replace: true })

      if (goToNextPage) {
        let page: SendFundsWizardPage = "amount"
        if (!searchParams.has("tokenId")) page = "token"
        else if (!searchParams.has("from")) page = "from"
        else if (!searchParams.has("to")) page = "to"
        const url = `/send/${page}?${searchParams.toString()}`
        navigate(url)
      }
    },
    [allTokensMap, navigate, searchParams, setSearchParams]
  )

  const remove = useCallback(
    (key: keyof SendFundsWizardParams) => {
      searchParams.delete(key)
      setSearchParams(searchParams, { replace: true })
    },
    [searchParams, setSearchParams]
  )

  const goto = useCallback(
    (page: SendFundsWizardPage, replace?: boolean) => {
      const url = `/send/${page}?${searchParams.toString()}`
      navigate(url, { replace })
    },
    [navigate, searchParams]
  )

  const gotoReview = useCallback(
    (allowReap: boolean) => {
      if (!from) throw new Error("Sender is not set")
      if (!to) throw new Error("Recipient is not set")
      if (!tokenId) throw new Error("Token is not set")
      if (!amount && !sendMax) throw new Error("Amount is not set")

      if (allowReap) searchParams.set("allowReap", "")
      else searchParams.delete("allowReap")

      navigate(`/send/confirm?${searchParams.toString()}`)
    },
    [amount, from, navigate, searchParams, sendMax, to, tokenId]
  )

  const gotoProgress = useCallback(
    ({ networkId, txId }: { networkId: string; txId: string }) => {
      const qs = new URLSearchParams()
      qs.set("txId", txId)
      qs.set("networkId", networkId)
      navigate(`/send/submitted?${qs.toString()}`)
    },
    [navigate]
  )

  return {
    entry,
    from,
    to,
    receivingRecipient,
    tokenId,
    tokenIds,
    amount,
    allowReap,
    sendMax,
    set,
    remove,
    goto,
    gotoReview,
    gotoProgress,
    recipientSource,
    setRecipientSource,
  }
}

export const [SendFundsWizardProvider, useSendFundsWizard] = provideContext(
  useSendFundsWizardProvider
)
