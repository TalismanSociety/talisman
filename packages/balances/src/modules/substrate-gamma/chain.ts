import { Binary } from "@polkadot-api/substrate-bindings"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { fetchStorageKeysPaged, queryStorageAt } from "@talismn/sapi"
import {
  compactMetadata,
  encodeMetadata,
  getStorageKeyPrefix,
  type parseMetadataRpc,
} from "@talismn/scale"
import z from "zod/v4"

import { fetchBestBlockHash, fetchRuntimeCallResult, hasStorageItem } from "../shared"
import { parseMetadataRpcCached } from "../shared/parseMetadataRpcCached"

export type GammaDeposit = {
  hotkey: string
  /** the funder */
  coldkey: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
}

export const PALLET = "SubtensorModule"
const SUBNET_GAMMA_ENABLED = "SubnetGammaEnabled"
export const GAMMA_DEPOSITS = "GammaDeposits"
export const GAMMA_BALANCES = "GammaBalances"
export const OWNER = "Owner"
export const COLDKEY_GAMMA_HOTKEYS = "ColdkeyGammaHotkeys"
const SUBNET_INFO_API = "SubnetInfoRuntimeApi"
const ALL_DYNAMIC_INFO = "get_all_dynamic_info"

const StoredDepositSchema = z.object({
  coldkey: z.string(),
  balance: z.bigint(),
  daily_spend_cap: z
    .object({ cap: z.bigint(), bucket: z.tuple([z.bigint(), z.bigint()]) })
    .optional(),
})

/** A `GammaDeposits` value. The cap's allowance was `available` at `block`. */
export type StoredGammaDeposit = {
  coldkey: string
  balance: bigint
  dailySpendCap: { cap: bigint; available: bigint; block: bigint } | null
}

export const toStoredGammaDeposit = (decoded: unknown): StoredGammaDeposit => {
  const { coldkey, balance, daily_spend_cap } = StoredDepositSchema.parse(decoded)
  if (!daily_spend_cap) return { coldkey, balance, dailySpendCap: null }
  const { cap, bucket } = daily_spend_cap
  return { coldkey, balance, dailySpendCap: { cap, available: bucket[0], block: bucket[1] } }
}

const GAMMA_REFILL_BLOCKS = 7200n
const MIN_GAMMA_AMOUNT = 100_000_000n

const min = (a: bigint, b: bigint) => (a < b ? a : b)

/** The runtime's `gamma_allowance`: the cap refills in full over 7200 blocks. */
const allowance = (
  { cap, available, block }: NonNullable<StoredGammaDeposit["dailySpendCap"]>,
  now: bigint
) => min(cap, available + (cap * (now > block ? now - block : 0n)) / GAMMA_REFILL_BLOCKS)

/** The deposit as the runtime's `get_gamma_deposit` reports it at block `now`. */
export const toGammaDeposit = (
  hotkey: string,
  { coldkey, balance, dailySpendCap }: StoredGammaDeposit,
  now: bigint
): GammaDeposit => {
  const spendable = dailySpendCap ? min(allowance(dailySpendCap, now), balance) : balance
  return {
    hotkey,
    coldkey,
    balance,
    // The runtime refuses a spend below its minimum unless the spend empties the deposit.
    spendable: spendable < MIN_GAMMA_AMOUNT && spendable !== balance ? 0n : spendable,
    dailySpendCap: dailySpendCap?.cap ?? null,
  }
}

/** A deposit whose spendable amount grows with the block number */
export const refills = ({ balance, dailySpendCap }: StoredGammaDeposit, now: bigint) => {
  if (!dailySpendCap) return false
  const allowed = allowance(dailySpendCap, now)
  return allowed < dailySpendCap.cap && allowed < balance
}

export const compactGammaMetadata = ({
  metadata,
  unifiedMetadata,
}: Pick<ReturnType<typeof parseMetadataRpc>, "metadata" | "unifiedMetadata">):
  | `0x${string}`
  | null => {
  if (!hasStorageItem(unifiedMetadata, PALLET, GAMMA_BALANCES)) return null

  compactMetadata(
    metadata,
    [
      {
        pallet: PALLET,
        items: [
          "GammaEnabled",
          SUBNET_GAMMA_ENABLED,
          GAMMA_DEPOSITS,
          COLDKEY_GAMMA_HOTKEYS,
          OWNER,
          GAMMA_BALANCES,
        ],
      },
    ],
    [{ runtimeApi: SUBNET_INFO_API, methods: [ALL_DYNAMIC_INFO] }]
  )
  return encodeMetadata(metadata)
}

export type GammaSubnet = { netuid: number; subnetName?: string; subnetSymbol?: string }

const DynamicInfosSchema = z.array(
  z
    .object({
      netuid: z.number(),
      token_symbol: z.array(z.number().int().min(0).max(255)),
      subnet_identity: z.object({ subnet_name: z.instanceof(Uint8Array) }).optional(),
    })
    .nullable()
)

const fetchSubnetIdentities = async (
  connector: IChainConnectorDot,
  networkId: string,
  metadataRpc: `0x${string}`,
  at: `0x${string}`
) => {
  const decoded = await fetchRuntimeCallResult<unknown>(
    connector,
    networkId,
    metadataRpc,
    SUBNET_INFO_API,
    ALL_DYNAMIC_INFO,
    [],
    at
  )
  const parsed = DynamicInfosSchema.safeParse(decoded)
  if (!parsed.success)
    throw new Error(
      `unsupported ${SUBNET_INFO_API}.${ALL_DYNAMIC_INFO} shape: ${z.prettifyError(parsed.error)}`,
      { cause: parsed.error }
    )

  return new Map(
    parsed.data.flatMap((info) => {
      if (!info) return []
      const subnetName = info.subnet_identity && Binary.toText(info.subnet_identity.subnet_name)
      const subnetSymbol = new TextDecoder().decode(Uint8Array.from(info.token_symbol))
      return [
        [
          info.netuid,
          { ...(subnetName && { subnetName }), ...(subnetSymbol && { subnetSymbol }) },
        ] as const,
      ]
    })
  )
}

export const fetchGammaSubnets = async ({
  connector,
  networkId,
  metadataRpc,
}: {
  connector: IChainConnectorDot
  networkId: string
  metadataRpc: `0x${string}`
}): Promise<GammaSubnet[]> => {
  const { builder } = parseMetadataRpcCached(metadataRpc)
  const enabledStorage = builder.buildStorage(PALLET, SUBNET_GAMMA_ENABLED)
  const depositsStorage = builder.buildStorage(PALLET, GAMMA_DEPOSITS)
  const heldStorage = builder.buildStorage(PALLET, GAMMA_BALANCES)
  const send = (method: string, params: unknown[]) => connector.send(networkId, method, params)

  const at = await fetchBestBlockHash(connector, networkId)
  const [enabledKeys, depositKeys, heldKeys, identities] = await Promise.all([
    fetchStorageKeysPaged(send, getStorageKeyPrefix(PALLET, SUBNET_GAMMA_ENABLED), { at }),
    fetchStorageKeysPaged(send, getStorageKeyPrefix(PALLET, GAMMA_DEPOSITS), { at }),
    fetchStorageKeysPaged(send, getStorageKeyPrefix(PALLET, GAMMA_BALANCES), { at }),
    fetchSubnetIdentities(connector, networkId, metadataRpc, at),
  ])
  const enabledValues = await queryStorageAt(send, enabledKeys, { at })

  const netuids = new Set([
    ...enabledKeys
      .filter((key) => {
        const value = enabledValues.get(key)
        return !!value && enabledStorage.value.dec(value) === true
      })
      .map((key) => (enabledStorage.keys.dec(key) as [number])[0]),
    ...depositKeys.map((key) => (depositsStorage.keys.dec(key) as [number, string])[0]),
    ...heldKeys.map((key) => (heldStorage.keys.dec(key) as [number, string])[0]),
  ])

  return [...netuids].sort((a, b) => a - b).map((netuid) => ({ netuid, ...identities.get(netuid) }))
}
