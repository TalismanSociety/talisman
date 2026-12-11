import { log } from "@common/log"
import {
  isAccountCompatibleWithNetwork,
  isKnownAddressCompatibleWithNetwork,
} from "@core/domains/accounts/helpers"
import {
  isAccountAddressEthereum,
  isAccountAddressSs58,
  isAccountPlatformEthereum,
  isAccountPlatformPolkadot,
  isAccountPlatformSolana,
} from "@core/domains/keyring/exports"
import { isAddressEqual } from "@talismn/crypto"
import {
  useBittensorRegistrationCheck,
  useUnregisteredRotatingAddresses,
} from "@ui/domains/Account/BittensorRegistration/useBittensorRegistration"
import { useAccounts } from "@ui/state/accounts"
import { useBalances } from "@ui/state/balances"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { useCallback, useEffect, useMemo, useRef } from "react"

/**
 * Unified address management for swaps.
 *
 * Replaces the old 5 separate address states with a simple {from, to} pair.
 * Platform-specific logic is derived from the Talisman Token type at consumption time.
 */
export function useSwapAddresses({
  fromAddress,
  setFromAddress,
  toAddress,
  setToAddress,
  fromTokenId,
  toTokenId,
}: {
  fromAddress: string | null
  setFromAddress: (v: string | null) => void
  toAddress: string | null
  setToAddress: (v: string | null) => void
  fromTokenId: string | null
  toTokenId: string | null
}) {
  // TODO: Support signet accounts
  const allAccounts = useAccounts()
  const ownedAccounts = useAccounts("owned")
  const balances = useBalances()
  const fromToken = useToken(fromTokenId ?? undefined)
  const toToken = useToken(toTokenId ?? undefined)
  const fromNetwork = useNetworkById(fromToken?.networkId)
  const toNetwork = useNetworkById(toToken?.networkId)
  const fromPlatform = fromToken?.platform ?? null
  const toPlatform = toToken?.platform ?? null

  const toNetworkIds = useMemo(() => (toNetwork ? [toNetwork.id] : []), [toNetwork])
  const toNetworkAccounts = useMemo(
    () =>
      toNetwork
        ? ownedAccounts.filter((account) => isAccountCompatibleWithNetwork(toNetwork, account))
        : [],
    [ownedAccounts, toNetwork]
  )
  const unregisteredOnToNetwork = useUnregisteredRotatingAddresses(toNetworkAccounts, toNetworkIds)
  const isUnregisteredOnToNetwork = useCallback(
    (address: string) =>
      [...unregisteredOnToNetwork].some((unregistered) => isAddressEqual(unregistered, address)),
    [unregisteredOnToNetwork]
  )
  const toAccount = useMemo(
    () =>
      toAddress
        ? toNetworkAccounts.find((account) => isAddressEqual(account.address, toAddress))
        : null,
    [toNetworkAccounts, toAddress]
  )
  const toCheck = useBittensorRegistrationCheck(toAccount, toNetwork?.id)
  const isToUnregisteredUnconfirmed =
    toCheck.registration === "unregistered" && (toCheck.isCachedAnswer || toCheck.hasCheckFailed)
  const toRegistration = isToUnregisteredUnconfirmed ? "unknown" : toCheck.registration
  const toRegistrationCheck = useMemo(
    () => ({ registration: toRegistration, hasCheckFailed: toCheck.hasCheckFailed }),
    [toRegistration, toCheck.hasCheckFailed]
  )

  // Track whether the user has explicitly picked an account via the account picker.
  // When true, auto-selection is suppressed to respect the user's choice.
  const fromAddressManuallySet = useRef(false)

  // Platform-specific account lists are still needed for derived values (fromEvmAccount, etc.)
  const substrateAccounts = useMemo(
    () => ownedAccounts.filter(isAccountAddressSs58),
    [ownedAccounts]
  )
  const ethAccounts = useMemo(() => ownedAccounts.filter(isAccountAddressEthereum), [ownedAccounts])
  const solanaAccounts = useMemo(
    () => ownedAccounts.filter(isAccountPlatformSolana),
    [ownedAccounts]
  )

  const fromAccount = useMemo(
    () =>
      fromAddress
        ? allAccounts.find((account) => isAddressEqual(account.address, fromAddress))
        : null,
    [allAccounts, fromAddress]
  )

  const fromEvmAccount = useMemo(
    () => ethAccounts.find((a) => a.address.toLowerCase() === fromAddress?.toLowerCase()),
    [ethAccounts, fromAddress]
  )
  const fromSubstrateAccount = useMemo(
    () => substrateAccounts.find((a) => a.address.toLowerCase() === fromAddress?.toLowerCase()),
    [fromAddress, substrateAccounts]
  )
  const fromSolanaAccount = useMemo(
    () => solanaAccounts.find((a) => a.address === fromAddress),
    [solanaAccounts, fromAddress]
  )

  // ─── Auto-select from address based on largest token balance ────
  useEffect(() => {
    if (!fromTokenId || !fromPlatform || !fromNetwork || fromAddressManuallySet.current) return

    const compatibleAccounts = ownedAccounts.filter((a) =>
      isAccountCompatibleWithNetwork(fromNetwork, a)
    )

    if (compatibleAccounts.length === 0) {
      setFromAddress(null)
      return
    }

    const accountsWithBalance = compatibleAccounts.map((a) => ({
      address: a.address,
      transferable:
        balances.find({ address: a.address, tokenId: fromTokenId }).each[0]?.transferable?.planck ??
        0n,
    }))

    accountsWithBalance.sort((a, b) => {
      if (a.transferable > b.transferable) return -1
      if (a.transferable < b.transferable) return 1
      return 0
    })

    const best = accountsWithBalance[0]
    setFromAddress(best?.address ?? null)
  }, [fromTokenId, fromPlatform, fromNetwork, ownedAccounts, balances, setFromAddress])

  // ─── Clear from address if it becomes incompatible with the network ─
  // Handles manually-set addresses that the auto-select effect skips.
  useEffect(() => {
    if (!fromAddress || !fromNetwork) return
    if (!isKnownAddressCompatibleWithNetwork(fromNetwork, fromAddress, allAccounts)) {
      fromAddressManuallySet.current = false
      setFromAddress(null)
    }
  }, [allAccounts, fromAddress, fromNetwork, setFromAddress])

  // ─── Auto-set to address when toTokenId changes ────────────────────
  useEffect(() => {
    if (!toNetwork && toAddress) return setToAddress(null) // if we don't know the toNetwork, we can't verify compatibility, so we reset toAddress to be safe
    if (!toTokenId || !toPlatform) return

    // TODO: looks like this can be simplified by just checking if the currently set toAddress is compatible with the new token's network, and if not, try to set it to the fromAddress if that is compatible, and if not just set it to null.
    // Keeping this for now because no bug found, but it's smelly
    switch (toPlatform) {
      case "ethereum": {
        if (
          toAddress &&
          (!toNetwork || isKnownAddressCompatibleWithNetwork(toNetwork, toAddress, allAccounts))
        )
          return

        if (!isAccountPlatformEthereum(fromAccount)) return setToAddress(null)
        return setToAddress(fromAddress)
      }
      case "polkadot": {
        if (
          toAddress &&
          (!toNetwork || isKnownAddressCompatibleWithNetwork(toNetwork, toAddress, allAccounts)) &&
          toRegistration !== "unregistered"
        )
          return

        if (
          !isAccountPlatformPolkadot(fromAccount) ||
          (toNetwork && !isAccountCompatibleWithNetwork(toNetwork, fromAccount)) ||
          isUnregisteredOnToNetwork(fromAccount.address)
        )
          return setToAddress(null)

        return setToAddress(fromAddress)
      }
      case "solana": {
        if (
          toAddress &&
          (!toNetwork || isKnownAddressCompatibleWithNetwork(toNetwork, toAddress, allAccounts))
        )
          return

        if (!isAccountPlatformSolana(fromAccount)) return setToAddress(null)
        return setToAddress(fromAddress)
      }
      default: {
        log.error(`platform ${toPlatform} not handled in updateSelectedAccountsOnAssetChange`)
        return setToAddress(null)
      }
    }
  }, [
    allAccounts,
    fromAccount,
    fromAddress,
    setToAddress,
    toTokenId,
    toPlatform,
    toAddress,
    toNetwork,
    toRegistration,
    isUnregisteredOnToNetwork,
  ])

  // ─── Callbacks for FromToAccountSelector ──────────────────────────

  const setFromAddressWithReset = useCallback(
    (address: string | null) => {
      if (address !== null) fromAddressManuallySet.current = true
      setFromAddress(address)
      setToAddress(null)
    },
    [setFromAddress, setToAddress]
  )

  const resetFromAddressManuallySet = useCallback(() => {
    fromAddressManuallySet.current = false
  }, [])

  const setFromAddressManuallySetCb = useCallback((v: boolean) => {
    fromAddressManuallySet.current = v
  }, [])

  return {
    fromAddress,
    toAddress,
    setFromAddress: setFromAddressWithReset,
    setToAddress,
    fromEvmAccount,
    fromSubstrateAccount,
    fromSolanaAccount,
    fromAccount,
    toRegistrationCheck,
    resetFromAddressManuallySet,
    setFromAddressManuallySet: setFromAddressManuallySetCb,
  }
}
