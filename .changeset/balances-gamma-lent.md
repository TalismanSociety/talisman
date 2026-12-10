---
"@talismn/balances": minor
---

`getGammaDeposits(balance)` marks a deposit lent when its key is neither the account nor linked on chain to it; a deposit whose key owner could not be read shows as balance. A deposit on the account's own key is a `free` value, so it counts as transferable; a lent deposit is a `reserved` value and counts as unavailable. `getGammaBorrowed(balance)` returns the gamma another coldkey funded on the account's own key. Borrowed gamma never counts in a total, so a balance that holds only borrowed gamma has a total of 0 and is still emitted.
