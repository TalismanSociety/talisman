---
"@talismn/util": patch
---

`formatDecimals` formats a value below its smallest digit at the precision it was asked for: `formatDecimals("0.0000001", 6)` is `"< 0.000001"`, not `"< < 0.0001"`, and the smallest value is formatted with the call's digits, options and locale. A negative value reads as its positive value with a minus sign: a value closer to zero than the last digit reads `"> -0.0001"` instead of `"-0"`, and the sign no longer counts as a digit (`-0.5966` was `"-0.6"`, `-1.23456` was `"-1.23"`, `-1234.56` was `"-1,240"`). A negative zero reads `"0"`.
