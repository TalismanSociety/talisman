import type { WalletTransactionInfo } from "@core/domains/transactions/types"
import {
  isNetworkKnown,
  isTokenCustom,
  isTokenKnown,
  type Network,
  networkIdFromTokenId,
  subDTaoTokenId,
  type Token,
} from "@talismn/chaindata-provider"
import { detectAddressEncoding } from "@talismn/crypto"

import { symbolForAnalytics, tokenIdStringForAnalytics } from "./schema"
import { CUSTOM_NETWORK_ID } from "./transactions"

export const SEND_ENTRIES = [
  "dashboard",
  "nav_menu",
  "token_details",
  "address_book",
  "unknown",
] as const
export type SendEntry = (typeof SEND_ENTRIES)[number]

export const SWAP_ENTRIES = [
  "dashboard",
  "bottom_nav",
  "get_started",
  "seek",
  "swap_plan",
  "finish_prompt",
] as const
export type SwapEntry = (typeof SWAP_ENTRIES)[number]

export const BUY_ENTRIES = [
  "dashboard",
  "nav_menu",
  "get_started",
  "no_tokens",
  "token_details",
] as const
export type BuyEntry = (typeof BUY_ENTRIES)[number]

export const RECEIVE_ENTRIES = [
  "dashboard",
  "account_header",
  "account_menu",
  "account_icon",
  "token_details",
  "get_started",
  "no_tokens",
  "address_book",
  "copy_toast",
] as const
export type ReceiveEntry = (typeof RECEIVE_ENTRIES)[number]

export const RECIPIENT_SOURCES = [
  "own_account",
  "signet_vault",
  "watched_account",
  "contact",
  "typed",
  "name_service",
  "prefilled",
  "unknown",
] as const
export type RecipientSource = (typeof RECIPIENT_SOURCES)[number]

export const SWAP_PROTOCOLS = [
  "simpleswap",
  "stealthex",
  "lifi",
  "chainflip",
  "bittensor-evm",
  "bittensor-dtao",
  "forevermoney",
] as const
export type SwapProtocol = (typeof SWAP_PROTOCOLS)[number]

export const SWAP_OUTCOMES = [
  "finished",
  "failed",
  "expired",
  "refunded",
  "invalid",
  "unknown",
] as const
export type SwapOutcome = (typeof SWAP_OUTCOMES)[number]

export const SWAP_SIDES = ["from", "to"] as const
export type SwapSide = (typeof SWAP_SIDES)[number]

export const SWAP_TOKEN_TABS = ["all", "recent", "popular"] as const
export type SwapTokenTab = (typeof SWAP_TOKEN_TABS)[number]

export const SWAP_FORM_STATES = [
  "no_tokens",
  "no_amount",
  "quoting",
  "no_quote",
  "insufficient_balance",
  "ready",
] as const
export type SwapFormState = (typeof SWAP_FORM_STATES)[number]
export const MAX_SWAP_PLAN_LEGS = 4

export const FEE_PRIORITIES = ["low", "medium", "high", "recommended", "custom"] as const
export const GAS_TYPES = ["eip1559", "legacy"] as const
export const RAMP_PROVIDERS = ["coinbase", "ramp"] as const
export const RAMP_DIRECTIONS = ["buy", "sell"] as const
export const REPLACE_TYPES = ["speed_up", "cancel"] as const
export const TX_PHASES = ["pre_broadcast", "approval", "submit"] as const

export const savedNetworkId = (network: { id: string }, known: boolean): string =>
  known ? network.id : CUSTOM_NETWORK_ID

export const networkIdForAnalytics = (network: Network | null | undefined): string =>
  network ? savedNetworkId(network, isNetworkKnown(network)) : CUSTOM_NETWORK_ID

export const tokenSymbolForAnalytics = (token: Token | null | undefined): string =>
  token && !isTokenCustom(token) ? symbolForAnalytics(token.symbol) : "unknown"

/** a dTAO position's id ends with its validator's address: only its subnet is reported */
const reportedTokenId = (token: Token) =>
  token.type === "substrate-dtao" ? subDTaoTokenId(token.networkId, token.netuid) : token.id

export const tokenIdForAnalytics = (token: Token | null | undefined): string =>
  token && isTokenKnown(token) ? tokenIdStringForAnalytics(reportedTokenId(token)) : "custom"

export const copiedNetworkId = (network: Network | null | undefined): string =>
  network ? networkIdForAnalytics(network) : "generic"

export const addressFormatOf = (address: string, legacy = false): string => {
  const format = legacy ? "legacy" : "standard"
  if (address.startsWith("tao_")) return `tao:${format}`
  try {
    return `${detectAddressEncoding(address)}:${format}`
  } catch {
    return `unknown:${format}`
  }
}

const SWAP_TX_PROTOCOLS: Partial<Record<WalletTransactionInfo["type"], SwapProtocol>> = {
  "swap-simpleswap": "simpleswap",
  "swap-stealthex": "stealthex",
  "swap-lifi": "lifi",
  "swap-chainflip": "chainflip",
  "swap-bittensor-evm": "bittensor-evm",
  "swap-forevermoney": "forevermoney",
  "swap-bittensor-dtao": "bittensor-dtao",
}

export const swapOfTransaction = (
  txInfo: WalletTransactionInfo | undefined
): { protocol: SwapProtocol; cross_chain: boolean } | null => {
  const protocol = txInfo && SWAP_TX_PROTOCOLS[txInfo.type]
  if (!protocol || !txInfo || !("fromTokenId" in txInfo) || !("toTokenId" in txInfo)) return null
  return { protocol, cross_chain: isCrossChain(txInfo.fromTokenId, txInfo.toTokenId) }
}

const isCrossChain = (fromTokenId: string, toTokenId: string): boolean => {
  try {
    return networkIdFromTokenId(fromTokenId) !== networkIdFromTokenId(toTokenId)
  } catch {
    return false
  }
}
