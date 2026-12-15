---
"@talismn/balances": minor
---

`getGammaPositions(balance)` returns held gamma, funded deposits and borrowed gamma. Only held gamma is free. All funded deposits are reserved. A deposit is `own` when its key matches the account or is linked to it, `lent` when the key is unlinked or linked to another account, and `unknown` when a different key's owner could not be read. Borrowed gamma remains visible and never counts towards totals.
