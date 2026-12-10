import type { SendEntry } from "@common/analytics/funds"
import { log } from "@common/log"
import type { Account } from "@core/domains/keyring/exports"
import { type Address, type Balance, Balances } from "@talismn/balances"
import type { TokenId } from "@talismn/chaindata-provider"
import { detectAddressEncoding } from "@talismn/crypto"
import { api } from "@ui/api"
import { useAccounts } from "@ui/state/accounts"
import { useBalances } from "@ui/state/balances"
import { isTransferableToken } from "@ui/util/isTransferableToken"
import { useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"

const isCompatibleAddress = (from: Address, to: Address) => {
  try {
    return detectAddressEncoding(from) === detectAddressEncoding(to)
  } catch (err) {
    log.error("Error detecting address encoding", { from, to, err })
    return false
  }
}

export const useSendFundsPopup = (
  entry: SendEntry,
  account: Account | null | undefined,
  tokenId?: TokenId,
  tokenIds?: TokenId[],
  to?: Address
) => {
  const { t } = useTranslation()
  const accounts = useAccounts("owned")
  const balances = useBalances("owned")
  const sendableTokenIds = useMemo(() => (tokenId ? [tokenId] : tokenIds), [tokenId, tokenIds])
  const { transferableBalance, holdsUntransferable } = useMemo(() => {
    const listed = balances.each.filter(
      (b) => !sendableTokenIds || sendableTokenIds.includes(b.tokenId)
    )
    const canSend = (b: Balance) => !!b.token && isTransferableToken(b.token)
    return {
      transferableBalance: new Balances(listed.filter(canSend)).sum.planck.transferable,
      holdsUntransferable: listed.some((b) => !canSend(b) && b.total.planck > 0n),
    }
  }, [balances, sendableTokenIds])

  const { canSendFunds, cannotSendFundsReason } = useMemo<{
    canSendFunds: boolean
    cannotSendFundsReason?: string
  }>(() => {
    if (account?.type === "watch-only")
      return {
        canSendFunds: false,
        cannotSendFundsReason: t("Watched accounts cannot send funds"),
      }

    if (account?.type === "signet")
      return {
        canSendFunds: false,
        cannotSendFundsReason: t("Please send funds on Signet: {{url}}", { url: account.url }),
      }
    if (sendableTokenIds && transferableBalance === 0n)
      return {
        canSendFunds: false,
        cannotSendFundsReason: holdsUntransferable
          ? t("This token is not transferable")
          : t("No tokens available to send"),
      }
    if (accounts.length === 0) {
      return {
        canSendFunds: false,
        cannotSendFundsReason: t("No accounts available"),
      }
    }
    if (to) {
      if (account && !isCompatibleAddress(account.address, to))
        return {
          canSendFunds: false,
          cannotSendFundsReason: t("Incompatible address types"),
        }
      if (!account && !accounts.some((a) => isCompatibleAddress(a.address, to)))
        return {
          canSendFunds: false,
          cannotSendFundsReason: t("None of your accounts can send funds to this address"),
        }
    }
    return { canSendFunds: true }
  }, [account, accounts, t, to, sendableTokenIds, transferableBalance, holdsUntransferable])

  const openSendFundsPopup = useCallback(() => {
    if (!canSendFunds) return
    api.sendFundsOpen({ entry, from: account?.address, tokenId, tokenIds, to })
  }, [account?.address, canSendFunds, entry, to, tokenId, tokenIds])

  return { canSendFunds, cannotSendFundsReason, openSendFundsPopup }
}
