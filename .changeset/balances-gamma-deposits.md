---
"@talismn/balances": minor
---

Read gamma credit deposits from Bittensor storage (spec 498 and later) and encode them as balance values. A capped deposit's spendable amount comes from its stored cap and the block number. The gamma an account holds at no key (`GammaBalances`) is its free amount and counts in totals. Gamma mini-metadata needs `GammaBalances`; older mini-metadata is rebuilt from the chain's metadata, and a subscription pins its block and metadata again on each runtime upgrade.
