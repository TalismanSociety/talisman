import { addressFormatOf, copiedNetworkId } from "@common/analytics/funds"
import { log } from "@common/log"
import { isAccountCompatibleWithNetwork } from "@core/domains/accounts/helpers"
import type { Account } from "@core/domains/keyring/exports"
import { getAccountGenesisHash, isAccountBittensorPq } from "@core/domains/keyring/exports"
import type { Address } from "@core/types/base"
import {
  type DotNetwork,
  type DotNetworkId,
  evmNativeTokenId,
  type Network,
  type NetworkId,
  type NetworkList,
  type Token,
} from "@talismn/chaindata-provider"
import {
  encodeAddressSs58,
  isAddressEqual,
  isEthereumAddress,
  isSs58Address,
  normalizeAddress,
} from "@talismn/crypto"
import { flows, useFlow } from "@ui/hooks/analytics/flows"
import { useAccountByAddress, useAccounts } from "@ui/state/accounts"
import {
  getNetworkById$,
  useNetworkByGenesisHash,
  useNetworkById,
  useNetworksMapById,
  useToken,
} from "@ui/state/chaindata"
import { copyAddress } from "@ui/util/copyAddress"
import { getAccountAvatarDataUri } from "@ui/util/getAccountAvatarDataUri"
import { getBase64ImageFromUrl } from "@ui/util/getBase64ImageFromUrl"
import { provideContext } from "@ui/util/provideContext"
import { useCallback, useEffect, useMemo, useState } from "react"
import { firstValueFrom } from "rxjs"

import type { CopyAddressWizardInputs } from "./types"
import { useCopyAddressModal } from "./useCopyAddressModal"

export type CopyAddressWizardPage = "chain" | "account" | "copy"
type CopyAddressWizardState = CopyAddressWizardInputs & { route: CopyAddressWizardPage }

const isAccountCompatibleWithChain = (
  accounts: Account[],
  chainsMap: NetworkList,
  address: Address | undefined | null,
  networkId: NetworkId | undefined | null
) => {
  if (!address || !networkId) return true

  const chain = networkId ? chainsMap[networkId] : null
  const account = accounts.find((a) => address && isAddressEqual(a.address, address))

  if (!account || !chain) {
    log.warn("unknown account/chain compatibility", { account, chain, address, chainId: networkId })
    return true
  }

  return isAccountCompatibleWithNetwork(chain as unknown as DotNetwork, account)
}

const getNextRoute = (inputs: CopyAddressWizardInputs): CopyAddressWizardPage => {
  if (!inputs.address) return "account"

  // chainId beeing null means we want to copy the substrate (generic) format
  // => check for undefined before redirecting to chain page
  if (isSs58Address(inputs.address) && inputs.networkId === undefined) return "chain"

  return "copy"
}

const getFormattedAddress = (
  address?: Address,
  network?: Network | null,
  legacyFormat?: boolean
) => {
  if (!address) return null

  try {
    if (network?.platform === "polkadot") {
      const prefix =
        legacyFormat && typeof network.oldPrefix === "number" ? network.oldPrefix : network.prefix

      return encodeAddressSs58(address, prefix)
    } else {
      return normalizeAddress(address)
    }
  } catch (err) {
    log.error("Failed to format address", { err })
  }

  return null
}

const getQrLogo = async (
  address: string | null,
  isGeneric: boolean,
  ethereum?: Token | null,
  network?: Network | null
) => {
  if (!address) {
    return undefined
  }

  if (isGeneric) {
    const avatar = getAccountAvatarDataUri(address, "polkadot-identicon")
    if (avatar) return avatar
  }

  const logo = isEthereumAddress(address) ? ethereum?.logo : network?.logo
  if (!logo) {
    return undefined
  }

  if (logo.startsWith("data:image")) return logo

  try {
    // firefox can't detect svg size if not specified, enforce 300x300
    const data = await getBase64ImageFromUrl(logo, { width: 300, height: 300 })
    return data?.startsWith("data:image") ? data : undefined
  } catch {
    return undefined
  }
}

const useCopyAddressWizardProvider = ({ inputs }: { inputs: CopyAddressWizardInputs }) => {
  const { open, close, isOpen } = useCopyAddressModal()

  const [state, setState] = useState<CopyAddressWizardState>(() => ({
    ...inputs,
    route: getNextRoute(inputs),
  }))
  useFlow(flows.receive, {
    active: isOpen && !!inputs.entry,
    entry: inputs.entry ?? "dashboard",
    step: state.route,
  })

  const ethereum = useToken(evmNativeTokenId("1"))

  const network = useNetworkById(state.networkId)

  const formattedAddress = useMemo(
    () => getFormattedAddress(state.address, network, state.legacyFormat),
    [network, state]
  )

  const [isLogoLoaded, setIsLogoLoaded] = useState(false)
  const [logo, setLogo] = useState<string>()
  useEffect(() => {
    setIsLogoLoaded(false)
    getQrLogo(formattedAddress, state.networkId === null, ethereum, network)
      .then(setLogo)
      .finally(() => setIsLogoLoaded(true))
  }, [network, ethereum, formattedAddress, state.networkId])

  const setStateAndUpdateRoute = useCallback((updates: Partial<CopyAddressWizardInputs>) => {
    setState((prev) => {
      const newState = { ...prev, ...updates } as CopyAddressWizardState
      return { ...newState, route: getNextRoute(newState) }
    })
  }, [])

  const accounts = useAccounts()
  const networksMap = useNetworksMapById({ activeOnly: true, includeTestnets: true })

  const setChainId = useCallback(
    (chainId: DotNetworkId | null, legacyFormat?: boolean) => {
      // if account & chain are not compatible, clear address
      const address = isAccountCompatibleWithChain(accounts, networksMap, state.address, chainId)
        ? state.address
        : undefined

      setStateAndUpdateRoute({ networkId: chainId, address, legacyFormat })
    },
    [accounts, networksMap, setStateAndUpdateRoute, state.address]
  )

  const setAddress = useCallback(
    (address: Address) => {
      if (state.networkId) {
        const chainId = isAccountCompatibleWithChain(
          accounts,
          networksMap,
          address,
          state.networkId
        )
          ? state.networkId
          : undefined
        setStateAndUpdateRoute({ address, networkId: chainId })
      } else if (
        state.networkId === null &&
        isAccountBittensorPq(accounts.find((a) => isAddressEqual(a.address, address)))
      )
        setStateAndUpdateRoute({ address, networkId: undefined })
      else setStateAndUpdateRoute({ address })
    },
    [accounts, networksMap, setStateAndUpdateRoute, state.networkId]
  )

  const goToAddressPage = useCallback(() => {
    setState((prev) => ({ ...prev, route: "account" }))
  }, [])

  const goToNetworkPage = useCallback(() => {
    setState((prev) => ({ ...prev, route: "chain" }))
  }, [])

  // If chain restricted account, automatically select the chain
  const account = useAccountByAddress(state.address)
  const targetChain = useNetworkByGenesisHash(getAccountGenesisHash(account))
  useEffect(() => {
    if (targetChain) setChainId(targetChain.id)
  }, [setChainId, targetChain])

  // called at the end of the wizard
  const copy = useCallback(async () => {
    if (!formattedAddress) return

    const onQrClick = () => {
      open({
        entry: "copy_toast",
        address: state.address,
        networkId: state.networkId,
        legacyFormat: state.legacyFormat,
        qr: true,
      })
    }

    if (!(await copyAddress(formattedAddress, onQrClick))) return
    flows.receive.completed({
      network_id: copiedNetworkId(network),
      address_format: addressFormatOf(formattedAddress, state.legacyFormat),
    })
    close()
  }, [close, formattedAddress, network, open, state])

  const copyText = useCallback(
    async (text: string, address: string, chainId?: string | null, legacyFormat?: boolean) => {
      const onQrClick = () => {
        open({ entry: "copy_toast", address, networkId: chainId, qr: true, legacyFormat })
      }

      if (!(await copyAddress(text, onQrClick))) return
      const network =
        (chainId ? networksMap[chainId] : null) ??
        (chainId ? await firstValueFrom(getNetworkById$(chainId)) : null)
      flows.receive.completed({
        network_id: copiedNetworkId(network),
        address_format: addressFormatOf(text, legacyFormat),
      })
      close()
    },
    [close, networksMap, open]
  )

  // shortcut called before the last screen of the wizard
  const copySpecific = useCallback(
    (address: string, chainId?: string | null, legacyFormat?: boolean) => {
      const chain = chainId ? networksMap[chainId] : null
      const formattedAddress =
        chain?.platform === "polkadot" && chain.account === "*25519"
          ? encodeAddressSs58(address, (legacyFormat && chain.oldPrefix) || chain.prefix)
          : address
      return copyText(formattedAddress, address, chainId, legacyFormat)
    },
    [copyText, networksMap]
  )

  const copyReceivingAddress = useCallback(
    (receivingAddress: string, chainId: string) => {
      if (!state.address) return
      return copyText(receivingAddress, state.address, chainId)
    },
    [copyText, state.address]
  )

  const ctx = {
    inputs,
    ...state,
    formattedAddress,
    logo,
    goToAddressPage,
    goToNetworkPage,
    setChainId,
    setAddress,
    network,
    copy,
    copySpecific,
    copyReceivingAddress,
    isLogoLoaded,
  }

  return ctx
}

export const [CopyAddressWizardProvider, useCopyAddressWizard] = provideContext(
  useCopyAddressWizardProvider
)
