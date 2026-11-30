---
"@talismn/token-rates": minor
---

Price gamma credits in `fetchTokenRates` at their 1 USD face value, converted to each currency with the network's native token rates. Remove `getGammaFaceValue`. `fetchTokenRates` now returns a `null` rate for every token in the list when none has a coingecko id, instead of `{}`.
