import { parseSubGammaTokenId } from "@talismn/chaindata-provider"
import { isAddressEqual } from "@talismn/crypto"

import type { AmountWithLabel, IBalance } from "../../types"
import type { GammaDeposit } from "./chain"
import { MODULE_TYPE } from "./config"

const DEPOSIT_LABEL_PREFIX = "gamma-deposit:"
const BORROWED_LABEL_PREFIX = "gamma-borrowed:"

type GammaDepositMeta = {
  type: "gamma-deposit"
  hotkey: string
  spendable: string
  dailySpendCap: string | null
}

type GammaBorrowedMeta = {
  type: "gamma-borrowed"
  lender: string
  spendable: string
  dailySpendCap: string | null
}

export type GammaDepositStatus = "open" | "capped" | "paused"

/**
 * "lent": the deposit's key is neither the account nor linked on chain to it, so another coldkey
 * controls what spends it. Unknown owners count as "balance".
 */
export type GammaDepositOwnership = "balance" | "lent"

export type GammaDepositView = {
  hotkey: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
  status: GammaDepositStatus
  ownership: GammaDepositOwnership
}

/** Gamma another coldkey funded on a deposit whose key is the account. Never in a total. */
export type GammaBorrowedView = {
  lender: string
  balance: bigint
  spendable: bigint
  dailySpendCap: bigint | null
  status: GammaDepositStatus
}

type GammaAmounts = Pick<GammaDepositView, "balance" | "spendable" | "dailySpendCap">

const getStatus = ({ balance, spendable, dailySpendCap }: GammaAmounts) => {
  if (dailySpendCap === 0n) return "paused"
  if (spendable < balance) return "capped"
  return "open"
}

/** `owners` null: the owner read did not happen; a key missing from it is linked to no coldkey */
const getOwnership = (
  account: string,
  hotkey: string,
  owners: ReadonlyMap<string, string | null> | null
): GammaDepositOwnership => {
  if (!owners || isAddressEqual(hotkey, account)) return "balance"
  const owner = owners.get(hotkey)
  return owner && isAddressEqual(owner, account) ? "balance" : "lent"
}

/** The account can spend the gamma on its own keys; gamma it lent is another coldkey's to spend. */
const VALUE_TYPE = { balance: "free", lent: "reserved" } as const

const toAmountMeta = ({ spendable, dailySpendCap }: GammaDeposit) => ({
  spendable: spendable.toString(),
  dailySpendCap: dailySpendCap?.toString() ?? null,
})

export const toGammaBalance = ({
  address,
  tokenId,
  funded,
  owners,
  borrowed,
  held = 0n,
}: {
  address: string
  tokenId: string
  funded: GammaDeposit[]
  owners: ReadonlyMap<string, string | null> | null
  borrowed: GammaDeposit | null
  /** gamma the account holds at no key: its own, with no cap */
  held?: bigint
}): (IBalance & { values: AmountWithLabel<string>[] }) | null => {
  const values = funded
    .filter(({ balance }) => balance > 0n)
    .map((deposit): AmountWithLabel<string> => {
      const { hotkey, balance } = deposit
      return {
        type: VALUE_TYPE[getOwnership(address, hotkey, owners)],
        label: `${DEPOSIT_LABEL_PREFIX}${hotkey}`,
        amount: balance.toString(),
        meta: {
          type: "gamma-deposit",
          hotkey,
          ...toAmountMeta(deposit),
        } satisfies GammaDepositMeta,
      }
    })
  if (borrowed && borrowed.balance > 0n)
    values.push({
      type: "extra",
      label: `${BORROWED_LABEL_PREFIX}${borrowed.coldkey}`,
      amount: borrowed.balance.toString(),
      meta: {
        type: "gamma-borrowed",
        lender: borrowed.coldkey,
        ...toAmountMeta(borrowed),
      } satisfies GammaBorrowedMeta,
    })
  if (held > 0n) values.push({ type: "free", label: "free", amount: held.toString() })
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

const isGammaBorrowedMeta = (meta: unknown): meta is GammaBorrowedMeta =>
  (meta as GammaBorrowedMeta | undefined)?.type === "gamma-borrowed"

const toAmounts = (
  amount: string,
  meta: Pick<GammaDepositMeta, "spendable" | "dailySpendCap">
): GammaAmounts => ({
  balance: BigInt(amount),
  spendable: BigInt(meta.spendable),
  dailySpendCap: meta.dailySpendCap === null ? null : BigInt(meta.dailySpendCap),
})

export const getGammaDeposits = (balance: Pick<IBalance, "values">): GammaDepositView[] =>
  (balance.values ?? []).flatMap(({ type, amount, meta }) => {
    if ((type !== "free" && type !== "reserved") || !isGammaDepositMeta(meta)) return []
    const amounts = toAmounts(amount, meta)
    return [
      {
        hotkey: meta.hotkey,
        ...amounts,
        status: getStatus(amounts),
        ownership: type === "free" ? "balance" : "lent",
      },
    ]
  })

export const getGammaBorrowed = (balance: Pick<IBalance, "values">): GammaBorrowedView | null => {
  const value = balance.values?.find(
    ({ type, meta }) => type === "extra" && isGammaBorrowedMeta(meta)
  )
  if (!value || !isGammaBorrowedMeta(value.meta)) return null
  const amounts = toAmounts(value.amount, value.meta)
  return { lender: value.meta.lender, ...amounts, status: getStatus(amounts) }
}
