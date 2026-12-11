import { isAccountCompatibleWithNetwork } from "@core/domains/accounts/helpers"
import {
  getAccountGenesisHash,
  isAccountBittensorPq,
  isAccountLedgerPolkadotGeneric,
} from "@core/domains/keyring/exports"
import { encodeAnyAddress, isEthereumAddress, normalizeAddress } from "@talismn/crypto"
import { CopyIcon, QrIcon } from "@talismn/icons"
import { IconButton } from "@ui/components/IconButton"
import { ScrollContainer } from "@ui/components/ScrollContainer"
import { SearchInput } from "@ui/components/SearchInput"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/Tooltip"
import { getBittensorReceivingAddress } from "@ui/domains/Account/BittensorRegistration/getBittensorReceivingAddress"
import { useBittensorRegistration } from "@ui/domains/Account/BittensorRegistration/useBittensorRegistration"
import { useBalancesFiatTotalPerNetwork } from "@ui/hooks/useBalancesFiatTotalPerNetwork"
import { useOpenClose } from "@ui/hooks/useOpenClose"
import { useAccountByAddress } from "@ui/state/accounts"
import { useBalancesByAddress, useIsBalanceInitializing } from "@ui/state/balances"
import { BITTENSOR_NETWORK_ID } from "@ui/state/bittensor"
import { useNetworks } from "@ui/state/chaindata"
import { shortenAddress } from "@ui/util/shortenAddress"
import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { AccountIcon } from "../Account/AccountIcon"
import { QuantumResistantFundsWarning } from "../Account/QuantumResistantFundsWarning"
import { NetworkLogo } from "../Networks/NetworkLogo"
import { CopyAddressExchangeWarning } from "./CopyAddressExchangeWarning"
import {
  type ChainFormat,
  CopyAddressFormatPickerDrawer,
  isMigratedFormat,
  type MigratedChainFormat,
} from "./CopyAddressFormatPickerDrawer"
import { CopyAddressLayout } from "./CopyAddressLayout"
import { useCopyAddressWizard } from "./useCopyAddressWizard"

const POLKADOT_PREFIX = 0
const POLKADOT_NETWORK_ID = "polkadot"

const ChainFormatButton = ({ format }: { format: ChainFormat }) => {
  const { t } = useTranslation()
  const { address, setChainId, copySpecific, copyReceivingAddress } = useCopyAddressWizard()
  const account = useAccountByAddress(address)
  const registration = useBittensorRegistration(account, format.chainId)
  const receivingAddress = useMemo(() => getBittensorReceivingAddress(account), [account])
  const isUnregistered = registration === "unregistered"
  const isCheckingRegistration = registration === "unknown"
  const { open: openWarning, isOpen: isWarningOpen, close: closeWarning } = useOpenClose()

  const [migratedFormatPicker, setMigratedFormatPicker] = useState<{
    format: MigratedChainFormat
    mode: "copy" | "qr"
  }>()

  const handleQrClick = useCallback(() => {
    if (isMigratedFormat(format)) setMigratedFormatPicker({ format, mode: "qr" })
    else setChainId(format.chainId)
  }, [format, setChainId])

  const handleCopyClick = useCallback(() => {
    if (isUnregistered && receivingAddress && format.chainId) {
      copyReceivingAddress(receivingAddress, format.chainId)
    } else if (format.chainId === null && !isEthereumAddress(format.address)) {
      openWarning()
    } else if (isMigratedFormat(format)) {
      setMigratedFormatPicker({ format, mode: "copy" })
    } else {
      copySpecific(format.address, format.chainId)
    }
  }, [copyReceivingAddress, copySpecific, format, isUnregistered, openWarning, receivingAddress])

  const handleWarningContinueClick = useCallback(() => {
    copySpecific(format.address, format.chainId)
  }, [copySpecific, format.address, format.chainId])

  const handleFormatPickerSelect = useCallback(
    (legacyFormat: boolean) => {
      if (!migratedFormatPicker) return
      const { format, mode } = migratedFormatPicker

      if (mode === "copy")
        copySpecific(
          legacyFormat ? format.oldAddress : format.address,
          format.chainId,
          legacyFormat
        )
      if (mode === "qr") {
        setChainId(format.chainId, legacyFormat)
      }

      // close drawer
      setMigratedFormatPicker(undefined)
    },
    [copySpecific, migratedFormatPicker, setChainId]
  )

  return (
    <div className="flex h-32 w-full items-center gap-6 px-12 text-body-secondary hover:bg-grey-800 hover:text-body">
      {format.chainId ? (
        <NetworkLogo className="shrink-0 text-xl" networkId={format.chainId} />
      ) : (
        <AccountIcon
          className="shrink-0 text-xl"
          address={format.address}
          type="polkadot-identicon"
        />
      )}
      <div className="flex grow flex-col gap-2 overflow-hidden text-left">
        <div className="truncate text-body">{format.name}</div>
        <div className="truncate text-body-secondary text-xs">
          <Tooltip>
            <TooltipTrigger asChild>
              <div>
                {isUnregistered && receivingAddress
                  ? t("{{address}} · Not registered", {
                      address: shortenAddress(receivingAddress, 8, 4),
                    })
                  : isCheckingRegistration
                    ? t("Checking registration…")
                    : shortenAddress(format.address, 10, 10)}
              </div>
            </TooltipTrigger>
            {!isCheckingRegistration && (
              <TooltipContent>
                {isUnregistered && receivingAddress ? (
                  <div className="max-w-xs break-all">{receivingAddress}</div>
                ) : (
                  format.address
                )}
              </TooltipContent>
            )}
          </Tooltip>
        </div>
      </div>
      {isCheckingRegistration ? null : (
        <div className="flex gap-6">
          <Tooltip>
            <TooltipTrigger asChild>
              <IconButton className="text-md" onClick={handleQrClick}>
                <QrIcon />
              </IconButton>
            </TooltipTrigger>
            <TooltipContent>{t("Show QR code")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <IconButton className="text-md" onClick={handleCopyClick}>
                <CopyIcon />
              </IconButton>
            </TooltipTrigger>
            <TooltipContent>{t("Copy to clipboard")}</TooltipContent>
          </Tooltip>
        </div>
      )}
      <CopyAddressExchangeWarning
        isOpen={isWarningOpen}
        onDismiss={closeWarning}
        onContinue={handleWarningContinueClick}
      />
      <CopyAddressFormatPickerDrawer
        format={migratedFormatPicker?.format}
        onDismiss={() => setMigratedFormatPicker(undefined)}
        onSelect={handleFormatPickerSelect}
      />
    </div>
  )
}

const ChainFormatsList = ({ formats }: { formats: ChainFormat[] }) => (
  <div className="flex flex-col">
    {formats.map((format) => (
      <ChainFormatButton key={format.key} format={format} />
    ))}
  </div>
)

export const CopyAddressChainForm = () => {
  const { address, inputs, goToAddressPage } = useCopyAddressWizard()
  const [search, setSearch] = useState("")
  const chains = useNetworks({ platform: "polkadot", activeOnly: false, includeTestnets: true })
  const { t } = useTranslation()

  const account = useAccountByAddress(address)
  const accountChain = useMemo(() => {
    const genesisHash = getAccountGenesisHash(account)
    return genesisHash && chains.find((c) => genesisHash === c.genesisHash)
  }, [account, chains])

  const balances = useBalancesByAddress(address)
  const isBalancesInitializing = useIsBalanceInitializing()
  const balancesPerNetwork = useBalancesFiatTotalPerNetwork(balances)

  const SUBSTRATE_FORMAT: Omit<ChainFormat, "address"> = useMemo(
    () => ({
      key: "substrate",
      chainId: null,
      prefix: null,
      name: `Substrate (${t("Generic")})`,
    }),
    [t]
  )
  const formats: ChainFormat[] = useMemo(() => {
    if (!address || !chains.length) return []

    const isBittensorOnly = isAccountBittensorPq(account)
    const polkadotPrefixNetworkIds = new Set(
      chains.filter((c) => c.prefix === POLKADOT_PREFIX).map((c) => c.id)
    )
    const fundedBalances = balances.each.filter((b) => b.total.planck > 0n)
    const isEmptyAccount = !isBalancesInitializing && !fundedBalances.length
    const hasFundsOnPolkadotPrefix = fundedBalances.some((b) =>
      polkadotPrefixNetworkIds.has(b.networkId)
    )
    const pinnedNetworkIds = isEmptyAccount
      ? [BITTENSOR_NETWORK_ID, POLKADOT_NETWORK_ID]
      : [POLKADOT_NETWORK_ID]
    const pinRank = (networkId: string) => {
      const index = pinnedNetworkIds.indexOf(networkId)
      return index === -1 ? pinnedNetworkIds.length : index
    }

    const sortedChains = chains
      .filter((c) => typeof c.prefix === "number" && c.account !== "secp256k1")
      .filter(
        (c) =>
          c.id !== POLKADOT_NETWORK_ID ||
          isEmptyAccount ||
          hasFundsOnPolkadotPrefix ||
          accountChain?.id === POLKADOT_NETWORK_ID
      )
      .filter(
        // if ledger generic account, restrict to compatible chains
        (c) => !isAccountLedgerPolkadotGeneric(account) || c.hasCheckMetadataHash
      )
      .filter((c) => !isBittensorOnly || isAccountCompatibleWithNetwork(c, account))
      .sort((a, b) => {
        const pinDiff = pinRank(a.id) - pinRank(b.id)
        if (pinDiff) return pinDiff

        if (balancesPerNetwork[a.id] || balancesPerNetwork[b.id])
          return (balancesPerNetwork[b.id] ?? 0) - (balancesPerNetwork[a.id] ?? 0)
        return (a.name ?? "").localeCompare(b.name ?? "")
      })

    return [
      ...(isBittensorOnly ? [] : [{ ...SUBSTRATE_FORMAT, address: normalizeAddress(address) }]),
      ...sortedChains.map<ChainFormat>((chain) => ({
        key: chain.id,
        chainId: chain.id,
        prefix: chain.prefix,
        oldPrefix: chain.oldPrefix,
        name: chain.name ?? "unknown",
        address: encodeAnyAddress(address, { ss58Format: chain.prefix }),
        oldAddress:
          typeof chain.oldPrefix === "number"
            ? encodeAnyAddress(address, { ss58Format: chain.oldPrefix })
            : undefined,
      })),
    ].filter((f) => !accountChain || accountChain.id === f.chainId)
  }, [
    address,
    chains,
    SUBSTRATE_FORMAT,
    account,
    balances,
    isBalancesInitializing,
    balancesPerNetwork,
    accountChain,
  ])

  const filteredFormats = useMemo(() => {
    if (!search) return formats
    const lowerSearch = search.toLocaleLowerCase()
    return formats.filter((format) => format.name.toLowerCase().includes(lowerSearch))
  }, [formats, search])

  return (
    <CopyAddressLayout
      title={t("Select network")}
      onBack={inputs.address ? undefined : goToAddressPage}
    >
      <div className="flex h-full min-h-full w-full flex-col overflow-hidden">
        <div className="flex min-h-fit w-full items-center gap-8 px-12 pb-8">
          <SearchInput onChange={setSearch} placeholder={t("Search by network name")} autoFocus />
        </div>
        <ScrollContainer className="scrollable h-full w-full grow overflow-x-hidden border-grey-700 border-t bg-black-secondary">
          <ChainFormatsList formats={filteredFormats} />
        </ScrollContainer>
        {isAccountBittensorPq(account) && (
          <QuantumResistantFundsWarning className="mx-12 my-8 shrink-0" />
        )}
      </div>
    </CopyAddressLayout>
  )
}
