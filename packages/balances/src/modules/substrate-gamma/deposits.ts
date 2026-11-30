import { parseSubGammaTokenId, SubGammaTokenSchema } from "@talismn/chaindata-provider"
import { isAddressEqual } from "@talismn/crypto"

import type { AmountWithLabel, IBalance } from "../../types"
import type { GammaDeposit } from "./chain"

const MODULE_TYPE = SubGammaTokenSchema.shape.type.value
const LABEL_PREFIX = "gamma-deposit:"

type GammaDepositMeta = {
  type: "gamma-deposit"
  hotkey: string
  spendable: string
  dailySpendCap: string | null
  /** coldkey the hotkey is linked to on chain; absent when it is linked to none or unknown */
  hotkeyOwner?: string
}

export type GammaDepositStatus = "open" | "capped" | "paused"

/** "lent": the API key is linked to a coldkey outside this wallet, which can spend the deposit */
export type GammaDepositOwnership = "balance" | "lent"

export type GammaDepositView = {
  hotkey: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
  status: GammaDepositStatus
  ownership: GammaDepositOwnership
}

type GammaDepositAmounts = Pick<GammaDepositView, "balance" | "spendable" | "dailySpendCap">

const getStatus = ({ balance, spendable, dailySpendCap }: GammaDepositAmounts) => {
  if (dailySpendCap === 0n) return "paused"
  if (spendable < balance) return "capped"
  return "open"
}

const getOwnership = (
  funder: string,
  { hotkey, hotkeyOwner }: Pick<GammaDepositMeta, "hotkey" | "hotkeyOwner">,
  walletAddresses: readonly string[]
): GammaDepositOwnership => {
  if (!hotkeyOwner || isAddressEqual(hotkeyOwner, funder)) return "balance"
  const inWallet = (address: string) => walletAddresses.some((a) => isAddressEqual(a, address))
  return inWallet(hotkeyOwner) || inWallet(hotkey) ? "balance" : "lent"
}

export const toGammaBalance = (
  address: string,
  tokenId: string,
  deposits: GammaDeposit[],
  hotkeyOwners?: ReadonlyMap<string, string | null> | null
): (IBalance & { values: AmountWithLabel<string>[] }) | null => {
  const values = deposits
    .filter(({ balance }) => balance > 0n)
    .map(({ hotkey, balance, spendable, dailySpendCap }): AmountWithLabel<string> => {
      const hotkeyOwner = hotkeyOwners?.get(hotkey)
      return {
        type: "reserved",
        label: `${LABEL_PREFIX}${hotkey}`,
        amount: balance.toString(),
        meta: {
          type: "gamma-deposit",
          hotkey,
          spendable: spendable.toString(),
          dailySpendCap: dailySpendCap?.toString() ?? null,
          ...(hotkeyOwner ? { hotkeyOwner } : {}),
        } satisfies GammaDepositMeta,
      }
    })
  if (!values.length) return null

  return {
    source: MODULE_TYPE,
    status: "live",
    address,
    tokenId,
    networkId: parseSubGammaTokenId(tokenId).networkId,
    values,
  }
}

const isGammaDepositMeta = (meta: unknown): meta is GammaDepositMeta =>
  (meta as GammaDepositMeta | undefined)?.type === "gamma-deposit"

const readDeposits = (balance: Pick<IBalance, "values">) =>
  (balance.values ?? []).flatMap(({ type, amount, meta }) => {
    if (type !== "reserved" || !isGammaDepositMeta(meta)) return []
    const amounts: GammaDepositAmounts = {
      balance: BigInt(amount),
      spendable: BigInt(meta.spendable),
      dailySpendCap: meta.dailySpendCap === null ? null : BigInt(meta.dailySpendCap),
    }
    return [{ meta, amounts }]
  })

export const getGammaDeposits = (
  balance: Pick<IBalance, "address" | "values">,
  walletAddresses: readonly string[]
): GammaDepositView[] =>
  readDeposits(balance).map(({ meta, amounts }) => ({
    hotkey: meta.hotkey,
    ...amounts,
    status: getStatus(amounts),
    ownership: getOwnership(balance.address, meta, walletAddresses),
  }))

export const getGammaSpendable = (balance: Pick<IBalance, "values">): bigint =>
  readDeposits(balance).reduce((sum, { amounts }) => sum + amounts.spendable, 0n)

export const getGammaLent = (
  balance: Pick<IBalance, "address" | "values">,
  walletAddresses: readonly string[]
): bigint =>
  getGammaDeposits(balance, walletAddresses)
    .filter(({ ownership }) => ownership === "lent")
    .reduce((sum, deposit) => sum + deposit.balance, 0n)
