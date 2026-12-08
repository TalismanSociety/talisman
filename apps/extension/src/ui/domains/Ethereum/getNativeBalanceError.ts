import { attachErrorCategory, type ErrorCategory } from "@common/analytics/errorCategory"
import { getMaxTransactionCost } from "@core/domains/ethereum/helpers"
import { formatDecimals } from "@talismn/util"
import type { TFunction } from "i18next"
import { formatUnits, type TransactionRequest } from "viem"

const DISPLAYED_DIGITS = 4

const countIntegerDigitsRoundedHalfUp = (planck: bigint, decimals: number) => {
  const unit = 10n ** BigInt(decimals)
  const integerPart = (planck + unit / 2n) / unit
  return integerPart === 0n ? 0 : integerPart.toString().length
}

const formatRoundedUp = (planck: bigint, decimals: number) => {
  const intDigits = countIntegerDigitsRoundedHalfUp(planck, decimals)
  const hiddenDigits = Math.max(0, decimals - DISPLAYED_DIGITS + intDigits)
  const step = 10n ** BigInt(hiddenDigits)
  const roundedUp = ((planck + step - 1n) / step) * step
  return formatDecimals(formatUnits(roundedUp, decimals), DISPLAYED_DIGITS)
}

export class NativeBalanceError extends Error {
  constructor(
    message: string,
    readonly category: Extract<ErrorCategory, "insufficient_balance" | "insufficient_gas">
  ) {
    super(message)
    this.name = "NativeBalanceError"
    attachErrorCategory(this, category)
  }
}

export const getNativeBalanceError = (
  tx: TransactionRequest,
  balance: bigint,
  nativeCurrency: { symbol: string; decimals: number },
  t: TFunction
): NativeBalanceError | null => {
  const { symbol, decimals } = nativeCurrency
  const value = tx.value ?? 0n

  if (value > balance)
    return new NativeBalanceError(
      t("Insufficient {{symbol}} balance", { symbol }),
      "insufficient_balance"
    )

  const maxCost = getMaxTransactionCost(tx)
  if (maxCost <= balance) return null

  return new NativeBalanceError(
    t("Not enough {{symbol}} for the max fee ({{maxFee}} {{symbol}})", {
      maxFee: formatRoundedUp(maxCost - value, decimals),
      symbol,
    }),
    "insufficient_gas"
  )
}
