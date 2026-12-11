import type { RecipientSource } from "@common/analytics/funds"
import {
  isAccountCompatibleWithNetwork,
  isAddressCompatibleWithNetwork,
} from "@core/domains/accounts/helpers"
import { isBittensorNetworkId } from "@core/domains/bittensor/exports"
import { type Account, type AccountType, isAccountBittensorPq } from "@core/domains/keyring/exports"
import {
  type DotNetwork,
  getNetworkGenesisHash,
  isNetworkDot,
  isNetworkEth,
  type Network,
} from "@talismn/chaindata-provider"
import {
  decodeSs58Address,
  getAccountPlatformFromAddress,
  isAddressEqual,
  isAddressValid,
  isSs58Address,
} from "@talismn/crypto"
import {
  EyeIcon,
  LoaderIcon,
  SignetIcon,
  TalismanHandIcon,
  UserIcon,
  XOctagonIcon,
} from "@talismn/icons"
import { useSendFundsWizard } from "@ui/apps/popup/pages/SendFunds/context"
import { Button } from "@ui/components/Button"
import { Drawer } from "@ui/components/Drawer"
import { DrawerContent } from "@ui/components/DrawerContent"
import { ScrollContainer } from "@ui/components/ScrollContainer"
import { SearchInput } from "@ui/components/SearchInput"
import { useUnregisteredRotatingAddresses } from "@ui/domains/Account/BittensorRegistration/useBittensorRegistration"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { useResolveNsName } from "@ui/hooks/useResolveNsName"
import { useAccounts } from "@ui/state/accounts"
import { useNetworkById, useToken } from "@ui/state/chaindata"
import { shortenAddress } from "@ui/util/shortenAddress"
import { useCallback, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { NetworkLogo } from "../Networks/NetworkLogo"
import { parseReceivingAddress } from "./receivingAddress"
import { SendFundsAccountsList } from "./SendFundsAccountsList"
import { useSendFunds } from "./useSendFunds"

type RecipientGroup = Extract<
  RecipientSource,
  "own_account" | "signet_vault" | "watched_account" | "contact"
>

const RECIPIENT_GROUP_BY_ACCOUNT_TYPE: Record<AccountType, RecipientGroup> = {
  keypair: "own_account",
  "ledger-ethereum": "own_account",
  "ledger-polkadot": "own_account",
  "ledger-solana": "own_account",
  "polkadot-vault": "own_account",
  signet: "signet_vault",
  "watch-only": "watched_account",
  contact: "contact",
}

const AddressFormatError = ({ chain }: { chain?: DotNetwork }) => {
  const { t } = useTranslation()
  return (
    <div className="flex h-min-h-full w-full flex-col items-center gap-4 px-12 py-7 align-center">
      <XOctagonIcon className="text-brand-orange text-lg" />
      <span className="text-body">{t("Address Format Mismatch")}</span>
      <p className="mt-4 text-center text-body-secondary">
        <Trans
          t={t}
          defaults="The address you've entered is not compatible with the <Chain><ChainLogo />{{chainName}}</Chain> chain. Please enter a compatible address or select a different chain to send on."
          components={{
            Chain: <div className="inline-flex items-baseline gap-1 text-body" />,
            ChainLogo: <NetworkLogo className="self-center" networkId={chain?.id} />,
          }}
          values={{ chainName: chain?.name ?? t("Unknown") }}
        />
      </p>
    </div>
  )
}

const UnknownAddressDrawer = ({
  close,
  isOpen,
  onProceed,
  address,
  chain,
}: {
  close: () => void
  isOpen: boolean
  onProceed: (address: string) => void
  address: string
  chain?: Network
}) => {
  const { t } = useTranslation()

  const handleProceedClick = useCallback(() => {
    onProceed(address)
    close()
  }, [close, onProceed, address])

  return (
    <Drawer
      analyticsId="unknown_address"
      containerId="main"
      isOpen={isOpen}
      anchor="bottom"
      onDismiss={close}
    >
      <DrawerContent className="flex max-w-105 flex-col items-center gap-12">
        <div className="flex flex-col gap-4 text-center">
          <p className="px-10 font-bold text-white">
            {t("Sending to the wrong network will result in a loss of funds")}
          </p>
          <p className="text-body-secondary text-sm">
            {t(
              "If you are sending to a centralized exchange, ensure this address is on the correct network."
            )}
          </p>
          <div className="mt-4 flex items-center justify-between gap-8 text-xs">
            <div className="text-body-secondary">{t("Selected Network")}</div>
            <div className="flex items-center gap-4 text-body">
              <NetworkLogo networkId={chain?.id} className="text-md" />
              {chain?.name}
            </div>
          </div>
        </div>
        <div className="grid w-full grid-cols-2 gap-8">
          <Button onClick={close}>{t("Cancel")}</Button>
          <Button primary onClick={handleProceedClick} data-testid="send-funds-proceed-button">
            {t("Proceed")}
          </Button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

export const SendFundsRecipientPicker = () => {
  const { t } = useTranslation()
  const { from, to, set, tokenId, setRecipientSource } = useSendFundsWizard()
  const { setRecipientWarning } = useSendFunds()
  const { open, close, isOpen } = useOpenClose()
  const [search, setSearch] = useState("")
  const token = useToken(tokenId)
  const network = useNetworkById(token?.networkId)

  // includes contacts
  const allAccounts = useAccounts("all")

  // consider only accounts that are compatible with the token's network
  const compatibleRecipients = useMemo(() => {
    if (!network) return []
    return allAccounts.filter(
      (account) =>
        isAccountCompatibleWithNetwork(network, account) &&
        !isAddressEqual(account.address, from ?? "")
    )
  }, [allAccounts, from, network])

  // resolve search
  const matchingAccounts = useMemo(() => {
    const lowerSearch = search.trim().toLowerCase()
    if (!lowerSearch) return compatibleRecipients

    return compatibleRecipients.filter(
      (account) =>
        account.name?.toLowerCase().includes(lowerSearch) ||
        account.address.toLowerCase().includes(lowerSearch)
    )
  }, [compatibleRecipients, search])

  const tokenNetworkIds = useMemo(() => (network ? [network.id] : []), [network])
  const unregisteredAddresses = useUnregisteredRotatingAddresses(
    compatibleRecipients,
    tokenNetworkIds
  )

  const groups = useMemo(() => {
    const groups: Record<RecipientGroup, (Account & { disabledReason?: string })[]> = {
      own_account: [],
      signet_vault: [],
      watched_account: [],
      contact: [],
    }
    for (const account of matchingAccounts) {
      groups[RECIPIENT_GROUP_BY_ACCOUNT_TYPE[account.type]].push(
        unregisteredAddresses.has(account.address)
          ? {
              ...account,
              disabledReason: t("Registration required on {{network}}", {
                network: network?.name ?? "Bittensor",
              }),
            }
          : account
      )
    }
    return groups
  }, [matchingAccounts, unregisteredAddresses, network, t])

  const [nsLookup, { isNsLookup, isNsFetching }] = useResolveNsName(search, {
    ens: isNetworkEth(network),
  })

  const newAddress = useMemo<{
    address: string
    name?: string
    ss58FormatError?: boolean
  } | null>(() => {
    if (!search || !network) return null

    // if we have a result in wallet accounts, then address is the one of our accounts
    // => no need to add an entry
    if (matchingAccounts.length) return null

    const canReceiveOnNetwork = (address: string) =>
      isAddressValid(address) &&
      isAddressCompatibleWithNetwork(network, address) &&
      !allAccounts.some(
        (account) =>
          isAccountBittensorPq(account) &&
          isAddressEqual(account.address, address) &&
          !isAccountCompatibleWithNetwork(network, account)
      )

    if (canReceiveOnNetwork(search)) {
      if (network.platform === "polkadot" && isSs58Address(search)) {
        const [, ss58Format] = decodeSs58Address(search)
        return {
          address: search,
          ss58FormatError: ![42, network.prefix, network.oldPrefix].includes(ss58Format),
        }
      }
      return { address: search }
    }

    if (isNsLookup && nsLookup && canReceiveOnNetwork(nsLookup)) {
      return { name: search, address: nsLookup }
    }

    return null
  }, [allAccounts, isNsLookup, matchingAccounts.length, network, nsLookup, search])

  const receivingRecipient = useMemo(() => {
    if (token?.type !== "substrate-native" || !isBittensorNetworkId(network?.id)) return null
    const recipient = parseReceivingAddress(search.trim())
    if (!recipient) return null
    const known = allAccounts.find((account) => isAddressEqual(account.address, recipient.address))
    return {
      receivingAddress: recipient.receivingAddress,
      account: {
        address: recipient.address,
        name: known?.name ?? shortenAddress(recipient.receivingAddress, 8, 8),
        subtitle: t("Receiving address for {{address}}", {
          address: shortenAddress(recipient.address),
        }),
        bittensorOnly: true,
      },
    }
  }, [token?.type, network?.id, search, allAccounts, t])

  const handleSelect = useCallback(
    (address: string) => {
      set("to", address, true)
      setRecipientWarning(undefined)
    },
    [set, setRecipientWarning]
  )

  const selectFrom = useCallback(
    (source: RecipientSource) => (address: string) => {
      setRecipientSource(source)
      handleSelect(address)
    },
    [handleSelect, setRecipientSource]
  )
  const newAddressSource = newAddress?.name ? "name_service" : "typed"

  const [unknownAddress, setUnknownAddress] = useState<string>()
  const handleSelectUnknownAddress = useCallback(
    (address: string) => {
      setRecipientSource(newAddressSource)
      switch (getAccountPlatformFromAddress(address)) {
        case "polkadot": {
          setUnknownAddress(address)
          open()
          break
        }
        default: {
          handleSelect(address)
          break
        }
      }
    },
    [handleSelect, newAddressSource, open, setRecipientSource]
  )

  const handleSelectReceivingAddress = useCallback(() => {
    if (!receivingRecipient) return
    setRecipientSource("typed")
    handleSelect(receivingRecipient.receivingAddress)
  }, [handleSelect, receivingRecipient, setRecipientSource])

  const handleSubmitSearch = useCallback(() => {
    if (receivingRecipient) return handleSelectReceivingAddress()
    if (!newAddress || newAddress.ss58FormatError) return
    setRecipientSource(newAddressSource)
    set("to", newAddress.address, true)
  }, [
    handleSelectReceivingAddress,
    newAddress,
    newAddressSource,
    receivingRecipient,
    set,
    setRecipientSource,
  ])

  return (
    <div className="flex h-full min-h-full w-full flex-col overflow-hidden">
      <div className="flex min-h-fit w-full items-center gap-8 px-12 pb-8">
        <div className="font-bold">{t("To")}</div>
        <div className="mx-1 grow overflow-hidden px-1">
          <SearchInput
            onSubmit={handleSubmitSearch}
            autoFocus
            onChange={setSearch}
            placeholder={t("Enter address")}
            after={
              isNsLookup && isNsFetching ? (
                <LoaderIcon className="shrink-0 animate-spin-slow text-body-disabled" />
              ) : null
            }
          />
        </div>
      </div>
      <ScrollContainer className="scrollable h-full w-full grow overflow-x-hidden border-grey-700 border-t bg-black-secondary">
        {isNetworkDot(network) && newAddress?.ss58FormatError ? (
          <AddressFormatError chain={network ?? undefined} />
        ) : (
          <>
            {receivingRecipient && (
              <SendFundsAccountsList
                allowZeroBalance
                accounts={[receivingRecipient.account]}
                genesisHash={getNetworkGenesisHash(network)}
                selected={to}
                onSelect={handleSelectReceivingAddress}
              />
            )}
            {newAddress && (
              <SendFundsAccountsList
                allowZeroBalance
                accounts={[newAddress]}
                noFormat // preserve user input chain format
                selected={to}
                onSelect={handleSelectUnknownAddress}
              />
            )}
            <SendFundsAccountsList
              allowZeroBalance
              accounts={groups.contact}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={selectFrom("contact")}
              header={
                <>
                  <UserIcon className="mr-2 inline align-text-top" />
                  <span>{t("Contacts")}</span>
                </>
              }
            />
            <SendFundsAccountsList
              allowZeroBalance
              accounts={groups.own_account}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={selectFrom("own_account")}
              header={
                <>
                  <TalismanHandIcon className="mr-2 inline-block align-text-top" />
                  {t("My Accounts")}
                </>
              }
              showBalances
              tokenId={tokenId}
            />
            <SendFundsAccountsList
              allowZeroBalance
              accounts={groups.signet_vault}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={selectFrom("signet_vault")}
              header={
                <>
                  <SignetIcon className="mr-2 inline-block align-text-top" />
                  {t("Signet Vaults")}
                </>
              }
              showBalances
              tokenId={tokenId}
            />
            <SendFundsAccountsList
              allowZeroBalance
              accounts={groups.watched_account}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={selectFrom("watched_account")}
              header={
                <>
                  <EyeIcon className="mr-2 inline-block align-text-top" />
                  {t("Followed only")}
                </>
              }
              showBalances
              tokenId={tokenId}
            />
          </>
        )}
      </ScrollContainer>
      {unknownAddress && (
        <UnknownAddressDrawer
          isOpen={isOpen}
          close={close}
          onProceed={handleSelect}
          address={unknownAddress}
          chain={network ?? undefined}
        />
      )}
    </div>
  )
}
