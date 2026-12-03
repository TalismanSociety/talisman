---
"@talismn/balances": minor
---

Read gamma from storage only, with no `GammaRuntimeApi` call, on Bittensor spec 498 and later: the spendable amount of a capped deposit comes from its stored cap and the block number. Show the gamma an account holds at no key (`GammaBalances`) as its free amount, counted in totals. Gamma mini-metadata now needs `GammaBalances`; older mini-metadata is rebuilt from the chain's metadata.
