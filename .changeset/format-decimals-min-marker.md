---
"@talismn/util": patch
---

`formatDecimals` shows a value below its smallest digit at the precision it was asked for: `formatDecimals("0.0000001", 6)` is `"< 0.000001"`, not `"< < 0.0001"`. The smallest value is formatted with the call's digits, options and locale.
