import { Binary } from "@polkadot-api/substrate-bindings"
import { toHex } from "@polkadot-api/utils"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { isAddressEqual, isSs58Address } from "@talismn/crypto"
import {
  fetchStorageKeysPaged,
  MAX_SUPPORTED_METADATA_VERSION,
  queryStorageAt,
} from "@talismn/sapi"
import {
  compactMetadata,
  encodeMetadata,
  getStorageKeyPrefix,
  type parseMetadataRpc,
} from "@talismn/scale"
import { u32 } from "scale-ts"
import z from "zod/v4"

import log from "../../log"
import { fetchRuntimeCallResult, hasRuntimeApi, hasStorageItem } from "../shared"
import { parseMetadataRpcCached } from "../shared/parseMetadataRpcCached"

export type GammaDeposit = {
  netuid: number
  hotkey: string
  /** the funder */
  coldkey: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
}

export class GammaWireShapeError extends Error {
  override name = "GammaWireShapeError"

  constructor(method: string, reason: string, options?: { cause?: unknown }) {
    super(`unsupported GammaRuntimeApi.${method} shape: ${reason}`, options)
  }
}

const RUNTIME_API = "GammaRuntimeApi"
const DEPOSITS_FOR_COLDKEY = "get_gamma_deposits_for_coldkey"
const DEPOSIT = "get_gamma_deposit"
export const PALLET = "SubtensorModule"
const SUBNET_GAMMA_ENABLED = "SubnetGammaEnabled"
export const GAMMA_DEPOSITS = "GammaDeposits"
export const OWNER = "Owner"
export const COLDKEY_GAMMA_HOTKEYS = "ColdkeyGammaHotkeys"
const SUBNET_INFO_API = "SubnetInfoRuntimeApi"
const ALL_DYNAMIC_INFO = "get_all_dynamic_info"

export const StoredDepositSchema = z.object({
  coldkey: z.string(),
  balance: z.bigint(),
  daily_spend_cap: z.object({ cap: z.bigint() }).optional(),
})

const DepositInfoSchema = z.object({
  netuid: z.number(),
  hotkey: z.string(),
  deposit: StoredDepositSchema,
  spendable: z.bigint(),
})

const DepositsForColdkeySchema = z.array(DepositInfoSchema)

const parseWireShape = <T extends z.ZodType>(method: string, schema: T, decoded: unknown) => {
  const parsed = schema.safeParse(decoded)
  if (!parsed.success)
    throw new GammaWireShapeError(method, z.prettifyError(parsed.error), { cause: parsed.error })
  return parsed.data as z.infer<T>
}

const toGammaDeposit = (
  method: string,
  { netuid, hotkey, deposit, spendable }: z.infer<typeof DepositInfoSchema>
): GammaDeposit => {
  if (spendable > deposit.balance)
    throw new GammaWireShapeError(
      method,
      `spendable ${spendable} exceeds balance ${deposit.balance}`
    )

  return {
    netuid,
    hotkey,
    coldkey: deposit.coldkey,
    balance: deposit.balance,
    spendable,
    dailySpendCap: deposit.daily_spend_cap?.cap ?? null,
  }
}

const parseDepositsForColdkey = (coldkey: string, decoded: unknown): GammaDeposit[] =>
  parseWireShape(DEPOSITS_FOR_COLDKEY, DepositsForColdkeySchema, decoded).map((info) => {
    if (!isAddressEqual(info.deposit.coldkey, coldkey))
      throw new GammaWireShapeError(
        DEPOSITS_FOR_COLDKEY,
        `deposit coldkey ${info.deposit.coldkey} is not the queried coldkey ${coldkey}`
      )
    return toGammaDeposit(DEPOSITS_FOR_COLDKEY, info)
  })

export const fetchOwnedGammaDeposits = async ({
  connector,
  networkId,
  metadataRpc,
  coldkeys,
  at,
}: {
  connector: IChainConnectorDot
  networkId: string
  metadataRpc: `0x${string}`
  coldkeys: string[]
  at: `0x${string}`
}): Promise<Map<string, GammaDeposit[] | Error>> =>
  new Map(
    await Promise.all(
      coldkeys.map(async (coldkey): Promise<[string, GammaDeposit[] | Error]> => {
        try {
          const decoded = await fetchRuntimeCallResult<unknown>(
            connector,
            networkId,
            metadataRpc,
            RUNTIME_API,
            DEPOSITS_FOR_COLDKEY,
            [coldkey],
            at
          )
          return [coldkey, parseDepositsForColdkey(coldkey, decoded)]
        } catch (error) {
          return [coldkey, error instanceof Error ? error : new Error(String(error))]
        }
      })
    )
  )

const networksWithoutOwner = new Set<string>()

/**
 * The coldkey each API key is linked to, for the linked keys only. Null when the metadata has no
 * `Owner` item or the read fails: the owners only decide the lent label, never the balance.
 */
export const fetchGammaHotkeyOwners = async ({
  connector,
  networkId,
  metadataRpc,
  hotkeys,
  at,
}: {
  connector: IChainConnectorDot
  networkId: string
  metadataRpc: `0x${string}`
  hotkeys: string[]
  at: `0x${string}`
}): Promise<ReadonlyMap<string, string> | null> => {
  const { unifiedMetadata, builder } = parseMetadataRpcCached(metadataRpc)
  if (!hasStorageItem(unifiedMetadata, PALLET, OWNER)) {
    if (!networksWithoutOwner.has(networkId))
      log.warn(
        `No ${PALLET}.${OWNER} in the gamma metadata of ${networkId}: no deposit shows as lent`
      )
    networksWithoutOwner.add(networkId)
    return null
  }

  try {
    const ownerStorage = builder.buildStorage(PALLET, OWNER)
    const keys = hotkeys.map((hotkey) => ownerStorage.keys.enc(hotkey))
    const values = await queryStorageAt(
      (method, params) => connector.send(networkId, method, params),
      keys,
      { at }
    )
    return new Map(
      hotkeys.flatMap((hotkey, i) => {
        const value = values.get(keys[i])
        if (!value) return []
        const owner: unknown = ownerStorage.value.dec(value)
        if (typeof owner !== "string" || !isSs58Address(owner))
          throw new Error(`${PALLET}.${OWNER} of ${hotkey} is not an address`)
        return [[hotkey, owner] as const]
      })
    )
  } catch (err) {
    log.warn(`Failed to read gamma API key owners on ${networkId}: no deposit shows as lent`, {
      err,
    })
    return null
  }
}

export type GammaDepositSlot = { netuid: number; hotkey: string }

/**
 * The deposits another coldkey funded on these (subnet, key) slots, above zero. `null` when the
 * read fails: the caller must not take that for "nothing is borrowed".
 */
export const fetchHeldGammaDeposits = async ({
  connector,
  networkId,
  metadataRpc,
  slots,
  at,
}: {
  connector: IChainConnectorDot
  networkId: string
  metadataRpc: `0x${string}`
  slots: GammaDepositSlot[]
  at: `0x${string}`
}): Promise<GammaDeposit[] | null> => {
  try {
    const { builder } = parseMetadataRpcCached(metadataRpc)
    const depositStorage = builder.buildStorage(PALLET, GAMMA_DEPOSITS)
    const keys = slots.map(({ netuid, hotkey }) => depositStorage.keys.enc(netuid, hotkey))
    const values = await queryStorageAt(
      (method, params) => connector.send(networkId, method, params),
      keys,
      { at }
    )
    const held = slots.filter((slot, i) => {
      const value = values.get(keys[i])
      if (!value) return false
      const deposit = StoredDepositSchema.parse(depositStorage.value.dec(value))
      return deposit.balance > 0n && !isAddressEqual(deposit.coldkey, slot.hotkey)
    })

    const infos = await Promise.all(
      held.map(async ({ netuid, hotkey }) => {
        const decoded = await fetchRuntimeCallResult<unknown>(
          connector,
          networkId,
          metadataRpc,
          RUNTIME_API,
          DEPOSIT,
          [netuid, hotkey],
          at
        )
        const info = parseWireShape(DEPOSIT, DepositInfoSchema.optional(), decoded)
        return info ? [{ ...toGammaDeposit(DEPOSIT, info), netuid, hotkey }] : []
      })
    )
    return infos.flat()
  } catch (err) {
    log.warn(`Failed to read borrowed gamma on ${networkId}`, { err })
    return null
  }
}

export const fetchMetadataRpcAt = (
  connector: IChainConnectorDot,
  networkId: string,
  at: `0x${string}`
) =>
  connector.send<`0x${string}`>(networkId, "state_call", [
    "Metadata_metadata_at_version",
    toHex(u32.enc(MAX_SUPPORTED_METADATA_VERSION)),
    at,
  ])

export const compactGammaMetadata = ({
  metadata,
  unifiedMetadata,
}: Pick<ReturnType<typeof parseMetadataRpc>, "metadata" | "unifiedMetadata">):
  | `0x${string}`
  | null => {
  if (!hasRuntimeApi(unifiedMetadata, RUNTIME_API, DEPOSITS_FOR_COLDKEY)) return null

  const gammaMethods =
    unifiedMetadata.apis
      .find(({ name }) => name === RUNTIME_API)
      ?.methods.map(({ name }) => name) ?? []
  compactMetadata(
    metadata,
    [
      {
        pallet: PALLET,
        items: ["GammaEnabled", SUBNET_GAMMA_ENABLED, GAMMA_DEPOSITS, COLDKEY_GAMMA_HOTKEYS, OWNER],
      },
    ],
    [
      { runtimeApi: RUNTIME_API, methods: gammaMethods },
      { runtimeApi: SUBNET_INFO_API, methods: [ALL_DYNAMIC_INFO] },
    ]
  )
  return encodeMetadata(metadata)
}

export type GammaSubnet = { netuid: number; subnetName?: string }

const DynamicInfosSchema = z.array(
  z
    .object({
      netuid: z.number(),
      subnet_identity: z.object({ subnet_name: z.instanceof(Uint8Array) }).optional(),
    })
    .nullable()
)

const fetchSubnetNames = async (
  connector: IChainConnectorDot,
  networkId: string,
  metadataRpc: `0x${string}`
) => {
  const decoded = await fetchRuntimeCallResult<unknown>(
    connector,
    networkId,
    metadataRpc,
    SUBNET_INFO_API,
    ALL_DYNAMIC_INFO,
    []
  )
  const parsed = DynamicInfosSchema.safeParse(decoded)
  if (!parsed.success)
    throw new Error(
      `unsupported ${SUBNET_INFO_API}.${ALL_DYNAMIC_INFO} shape: ${z.prettifyError(parsed.error)}`,
      { cause: parsed.error }
    )

  return new Map(
    parsed.data.flatMap((info) => {
      const subnetName = info?.subnet_identity && Binary.toText(info.subnet_identity.subnet_name)
      return info && subnetName ? [[info.netuid, subnetName] as const] : []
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
  const send = (method: string, params: unknown[]) => connector.send(networkId, method, params)

  const [enabledKeys, depositKeys, subnetNames] = await Promise.all([
    fetchStorageKeysPaged(send, getStorageKeyPrefix(PALLET, SUBNET_GAMMA_ENABLED)),
    fetchStorageKeysPaged(send, getStorageKeyPrefix(PALLET, GAMMA_DEPOSITS)),
    fetchSubnetNames(connector, networkId, metadataRpc),
  ])
  const enabledValues = enabledKeys.length ? await queryStorageAt(send, enabledKeys) : new Map()

  const netuids = new Set([
    ...enabledKeys
      .filter((key) => {
        const value = enabledValues.get(key)
        return !!value && enabledStorage.value.dec(value) === true
      })
      .map((key) => (enabledStorage.keys.dec(key) as [number])[0]),
    ...depositKeys.map((key) => (depositsStorage.keys.dec(key) as [number, string])[0]),
  ])

  return [...netuids]
    .sort((a, b) => a - b)
    .map((netuid) => {
      const subnetName = subnetNames.get(netuid)
      return subnetName ? { netuid, subnetName } : { netuid }
    })
}
