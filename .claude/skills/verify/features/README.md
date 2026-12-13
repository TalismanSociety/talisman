# Talisman verification map

The maintained source for verifying the user-facing behaviour of the Talisman extension. Read this index, then use the matching feature file as the recipe. [`../SKILL.md`](../SKILL.md) owns launch, doctor, evidence and cleanup.

## Baseline preconditions

- `.claude/skills/verify/bin/doctor.mjs` prints only `PASS` lines.
- `$RUN` exists and `tabs.sh baseline "$RUN"` ran.
- `ab` is `.claude/skills/verify/bin/ab`, as [`../SKILL.md`](../SKILL.md) step 3 defines it: agent-browser on this checkout's browser.
- The wallet holds the test accounts in [Test accounts](#test-accounts).
- `EXT` is `chrome-extension://akcdepjilgckjbngkhjghfnmnnkdnmno`.
- The dev Chrome window may be narrow (1050 px seen). Wide dashboard layouts then clip: a clipped control can ignore `ab find … click`. Use the direct route in the feature file, or click through `ab eval`.

## Test accounts

A run signs only with test accounts. Each developer restores their own wallet backup, so account and recovery phrase names differ from one profile to the next. The recipes name roles, not accounts:

| Role | Type |
| --- | --- |
| `<evm1>`, `<evm2>` | Ethereum |
| `<sub1>`, `<sub2>` | Polkadot |
| `<sol1>`, `<sol2>` | Solana |
| `<pq1>` | Quantum-resistant (Bittensor only), standard key |

`<sub1 name>` and `<sub1 address>` stand for that account's name and address in your wallet. Two accounts per type let a transfer stay between the wallet's own accounts. Which accounts fill these roles is the developer's declaration, not the skill's: read it from your instructions (for example, a name prefix the developer allows you to sign with) before the first signature. With no declaration, the recipes that sign are unreachable: skip them and record the skip in `notes.md`.

Set the test accounts up once in the dev profile, by hand:

1. Use a recovery phrase dedicated to testing, never the one of a personal wallet. Its accounts may hold real funds, but only amounts you accept to lose: the dev profile keeps the phrase on disk, and runs sign with these accounts.
2. Add two accounts per type from it (`$EXT/dashboard.html#/accounts/add/derived?platform=<ethereum|polkadot|solana>`), and tell your agent which they are. For `<pq1>`, the phrase needs 24 words: add it with `$EXT/dashboard.html#/accounts/add/derived?platform=polkadot&curve=bittensor-mldsa65`.
3. For [Send funds](./send-funds.md), fund `<sub1>` with testTAO on Bittensor testnet. Testnets are off in a new profile: the recipe says how to turn that network on.

An agent does not create, rename or fund these accounts. When one is missing or has no balance, skip the recipes that need it and record the skip in `notes.md`.

## Driving conventions

- Open every extension page with `ab tab new "$EXT/<page>.html#/<route>"`, then `ab wait --text` for its heading.
- The session stays on the tab it opened last. `ab tab list` prints the tab ids, and `ab tab <id>` goes back to one. A snapshot ref does not survive a tab switch: take a new snapshot before you click.
- Prefer `data-testid`, then role and accessible name, then placeholder, then a snapshot ref.
- Each mutation has an undo in its feature file. Run it before cleanup.
- Read the side effect from the service worker with `sw-eval.mjs`, not only from the screen.
- Refer to accounts by role (`<sub1>`), never by an account or recovery phrase name from your own profile. A name the run creates itself, such as `Verify Watched`, is fine.

## Proof and skip reporting

- Screenshot the action and the resulting state, with absolute paths into `$RUN`.
- Save each `sw-eval.mjs` read as JSON in `$RUN`.
- Record in `$RUN/notes.md` the feature id and entry point of each artefact, and each entry point skipped with its unmet precondition.

## Feature entry contract

Each feature file has an H1 title, one paragraph on the user-visible behaviour, then exactly four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with agent-browser`, `Gotchas`. Keep implementation detail out; name user paths, handles, required state, commands and observable proof.

## Features

- [Watched account](./watched-account.md): add and remove a watch-only account. Driven end to end on 2026-12-14.
- [Portfolio](./portfolio.md): balances per account and in total, in the dashboard and the popup, and a dashboard that stays live across a background restart. Driven on 2026-12-14 in the dashboard and the popup. Hide balances, background restart and the popup coachmark were last driven on 2026-12-08. The NFT tab was last driven on 2026-12-04. The popup bottom nav `Swap` was last driven on 2026-11-25.
- [Dapp connect and sign](./dapp-connect-sign.md): a web page asks for accounts and a signature through the injected providers. Driven on 2026-12-14 with a Substrate connection that holds a quantum-resistant account. Driven on 2026-12-08 (EVM, Substrate and Solana connect, EVM sign and reject, sign-in domain refusal on EVM, the invalid `createTransaction` payload, and the metadata failure screen for another runtime version). The network pill was last driven on 2026-12-04. The screen for a payload that cannot be prepared was last driven on 2026-12-02. The Substrate and Solana sign-in refusal, the Developer mode warning on EVM and the signed remark were last driven on 2026-11-25, the Developer mode warning on Substrate on 2026-11-06. Not reached: what a dapp sees across a background restart, because a dev build reloads its tab.
- [Send funds](./send-funds.md): the popup send wizard, from token choice to a submitted transaction. Driven on 2026-12-14 up to the amount page of a testTAO send: no test account held testTAO, so `Review` stayed disabled. A testTAO transfer and send to a name were last driven on 2026-12-08. Fee priority was last driven on 2026-12-07 with its insufficient ETH reason. The picker of a token's page was last driven on 2026-11-25. Not reached: the header `Send` of a token's page, because every token the test wallet holds has a price chart there.
- [Swap](./swap.md): the swap modal, from token choice to a settled swap. Driven on 2026-12-14 up to the `Recipient` list of TAO on Bittensor EVM to TAO on Bittensor. Driven on 2026-12-08 with the testnet route up to `Escape` on its Confirm step, and a mainnet SimpleSwap quote up to its Confirm step. A StealthEX quote was last driven on 2026-12-02. A signed testnet route was last driven on 2026-11-25, the two-step plan up to its Confirm step on 2026-11-16, and a signed mainnet route on 2026-11-06.
- [Earn and TAO dashboard](./earn.md): positions, opportunities, subnets, the staking dialog and its SEEK fee pill. Driven read-only on 2026-12-14 up to "Confirm Staking": nothing staked or claimed. The pill of a wallet that stakes SEEK was last driven on 2026-12-08. A wallet without SEEK has not been driven.
- [Connected sites](./connected-sites.md): review, disconnect and forget dapp connections in Settings. Driven on 2026-12-14 on the Substrate tab, `Connect All` and forget included. The one-account toggle and the Solana forget were last driven on 2026-12-08.
- [Copy address](./copy-address.md): copy an address or show its QR code in a network's format, with `Back` from the network picker. Driven on 2026-12-14 from the popup with no account, and from the dashboard with an account.
- [Analytics events](./analytics-events.md): read the dev event log through the service worker and trace a flow attempt, including `_abandoned` after the page closes. Driven on 2026-12-14 with the `bittensor_registration` flow and `Escape`, usage analytics off. Driven on 2026-12-08 with the completed backup flow, `Escape`, and a worker exception with Error reporting off. A closed page mid-flow was last driven on 2026-12-02. The wrong password, page exceptions and Error reporting on were last driven on 2026-11-25, the throttle on 2026-11-16. The error boundary step has not been driven.
- [Ledger accounts on the emulator](./ledger.md): connect a Ledger account from Speculos, sign a dapp message on the device, reject on the device, and the error when the emulator is down. Driven on 2026-12-14 up to connecting and removing the account, from a runner container. Signing, rejecting and the stopped emulator were last driven on 2026-11-25: the runs since had no instruction that allowed signing with the emulator's accounts.
- [Phishing warning](./phishing.md): the warning page for a site on a phishing list, `I trust this site` and its undo, and `Get me out of here`. Driven on 2026-12-14 with a reported host and `Get me out of here`. Trusted sites and the lookalike were last driven on 2026-12-08. Not reached: a path entry, because the only one that loads as a page is a live scam page.
- [Quantum-resistant accounts](./quantum-resistant.md): create a Bittensor-only account with a standard or rotating key, its `tao_…` receiving address, the registration banner and form up to `Cancel`, and how dapps, Send and Swap treat it. Driven on 2026-12-14 from a runner container, nothing registered or signed. Not reached: a registration or a send to a `tao_…` address, which lock a deposit for good.
- [Buy/Sell](./buy-sell.md): the fiat on-ramp and off-ramp modal, its currency flags, and the providers' offers. Driven on 2026-12-14 from the dashboard, and on 2026-12-08 from the popup. Not reached: an offer. On 2026-12-08 both providers refused the run's region. On 2026-12-14 Coinbase refused it, and Ramp read "Asset TAO is not available yet." for TAO.

Every recipe has been driven live. A step that fails on a later run is drift: correct the recipe.
