import BigNumber from "./configureBigNumber"

const MIN_DIGITS = 4 // less truncates more than what compact formating is
export const MAX_DECIMALS_FORMAT = 12

/**
 * Custom decimal number formatting for Talisman: `digits` digits, counting the integer part, the
 * last one rounded half away from zero. At 4 digits, 1.23456 is "1.235", 0.0005966 is "0.0006"
 * and 12345 is "12.35K": a value below 1 keeps at most `digits` decimal places, and a value above
 * 9999 takes compact notation. A value closer to zero than the last digit reads "< 0.0001", or
 * "> -0.0001" below zero. A negative value reads as its positive value with a minus sign.
 * note that the NumberFormat().format() call is the ressource heavy part, it's not worth trying to optimize other parts
 * @param num input number
 * @param digits number of digits to display, at least 4
 * @param options formatting options, passed to Intl.NumberFormat
 * @param locale locale used to format the number
 * @returns the formatted value
 */
export const formatDecimals = (
  num?: string | number | null | BigNumber,
  digits = MIN_DIGITS,
  options: Partial<Intl.NumberFormatOptions> = {},
  locale = "en-US"
): string => {
  if (num === null || num === undefined) return ""
  if (digits < MIN_DIGITS) digits = MIN_DIGITS

  const value = new BigNumber(num)
  // a value closer to zero than the last digit shows the smallest value this call can show,
  // formatted with the same arguments: "< 0.0001", or "< 0.000001" for 6 digits
  const minDisplayVal = 1 / 10 ** digits
  if (value.gt(0) && value.lt(minDisplayVal))
    return `< ${formatDecimals(minDisplayVal, digits, options, locale)}`
  if (value.lt(0) && value.gt(-minDisplayVal))
    return `> ${formatDecimals(-minDisplayVal, digits, options, locale)}`

  // count the integer digits, without the sign (integerValue rounds half up, so 0.5966 counts one)
  const integerPart = value.abs().integerValue()
  const intDigits = integerPart.isEqualTo(0) ? 0 : integerPart.toString().length

  // round to `digits` digits ourselves, half away from zero (bignumber's default rounding mode):
  // Intl's significant digits alone would show every digit of 0.0005966
  let roundedValue = value
  // round off the fraction digits past `digits`
  const excessFractionDigitsPow10 = new BigNumber(10).pow(
    digits > intDigits ? digits - intDigits : 0
  )

  roundedValue = roundedValue
    .multipliedBy(excessFractionDigitsPow10)
    .integerValue()
    .dividedBy(excessFractionDigitsPow10)

  // round off the integer digits past `digits`
  const excessIntegerDigits = new BigNumber(intDigits > digits ? intDigits - digits : 0)
  const excessIntegerDigitsPow10 = new BigNumber(10).pow(excessIntegerDigits)
  if (excessIntegerDigits.gt(0))
    roundedValue = roundedValue
      .dividedBy(excessIntegerDigitsPow10)
      .integerValue()
      .multipliedBy(excessIntegerDigitsPow10)

  // format

  return Intl.NumberFormat(locale, {
    // compact notation (K, M, B) if above 9999
    notation: roundedValue.abs().gt(9999) ? "compact" : "standard",
    // NOTE: possible values are from `0` to `21`
    // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat/NumberFormat#maximumsignificantdigits
    maximumSignificantDigits: Math.max(
      1,
      Math.min(digits + (roundedValue.abs().lt(1) ? 1 : 0), 21)
    ),
    ...options,
  }).format(
    // a negative zero formats as "0", not "-0"
    roundedValue.isZero() ? 0 : roundedValue.toNumber()
  )
}
