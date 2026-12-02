# Portfolio

A user sees the fiat total and token balances of all accounts, or of one account, with per-token detail. The dashboard and the popup show the same data in two layouts.

## Sub-features

- `portfolio-total` shows the total over "All Accounts" and per account in the sidebar.
- `portfolio-tokens` lists token balances for the selected account, with search and sort.
- `portfolio-token-detail` opens one token with its per-network and per-account breakdown. Its Send icons are in [Send funds](./send-funds.md).
- `portfolio-nfts` shows the NFTs tab.
- `portfolio-defi`: the DeFi tab only reads "DeFi has moved to Earn", with a `Go to Earn` button. Positions live in Earn.
- `portfolio-background-restart`: an open dashboard or popup stays live when Chrome restarts the background: its balances keep updating, and a lock still reaches it.

## How to get to it (user POV)

- Dashboard: `dashboard.html#/portfolio` (tokens at `#/portfolio/tokens`, one account with `?account=<address>`).
- Popup: `popup.html#/portfolio` lists the accounts with their totals; the token list is at `popup.html#/portfolio/tokens`.
- Token detail: click a token row, or `#/portfolio/tokens/<symbol>`.

## Driving it with agent-browser

Preconditions:

- The wallet is unlocked and holds at least one account. This recipe only reads, so any account works; the steps use `<sub1>`.
- For the sum of the sidebar values: no folder and no followed-only account. A folder is one sidebar row, and a followed-only account has a sidebar value that the total leaves out.

- **Open all accounts.** `ab tab new "$EXT/dashboard.html#/portfolio"`, `ab wait --text "All Accounts"`. The URL settles on `#/portfolio/tokens`. The sidebar lists each account with a fiat value. Screenshot.
- **Select one account.** `ab find text "<sub1 name>" click`. The URL gains `?account=<address>` and the header shows the account name with its total. Wait for the token rows: skeleton rows show while balances load.
- **Search.** `ab find placeholder "Search" fill "TAO"`. Only matching tokens stay.
- **Open a token.** Click a token row by its snapshot ref (for example `TAO`), without a hover first. The URL becomes `#/portfolio/tokens/TAO?account=<address>` and the page shows per-network rows for that token.
- **Cross-check.** The same wallet in the popup: `ab tab new "$EXT/popup.html#/portfolio"`, `ab wait --text "Total Portfolio"`. If "Expand has moved here" shows, dismiss it first: `ab find role button click --name "Got it"`. The page shows "Total Portfolio" and one row per account; `#/portfolio/tokens` shows the token rows. The total matches the dashboard within the rounding of the currency.
- **Prove the numbers from a second view.** The popup `#/portfolio` total, the dashboard "All Accounts" total and the per-account sidebar values come from one in-memory computation (`ui/state/balanceTotals.ts`). The popup `#/portfolio/tokens` "Total Portfolio" sums the balances on its own, so it is an independent check. It sums only the networks of its network filter: leave the filter on all networks. Open the views together and compare the four in one read: a page opened minutes earlier holds an older total, and this page can trail the others by a few dollars until its next update. Do not read `chrome.storage.local` `balanceTotals`: it is a stale leftover that current code never writes (zeros and addresses that are not in the wallet).

- **Background restart.** With the dashboard `#/portfolio` tab open, run `.claude/skills/verify/bin/sw-restart.mjs > "$RUN/<nn>-sw-restart.json"`: `after` differs from `before`, and the wallet stays unlocked. Prove that the dashboard still listens: open `$EXT/popup.html#/portfolio`, click `More` (after `Got it` if the coachmark shows), then `Lock Wallet`. The dashboard tab closes with the popup tab: list the targets with `curl -s "localhost:$(.claude/skills/verify/bin/cdp-port.mjs)/json/list"`. Then unlock: with `PASSWORD` set, run the doctor until it passes (see the unlock gotcha in [`../SKILL.md`](../SKILL.md#gotchas)); without it, open `$EXT/popup.html` in a new tab and use its password field.

## Gotchas

- Balances stream in: a total read in the first seconds is partial. Wait until the value stops changing between two screenshots. In a new runner container, totals kept rising for several minutes, so two equal screenshots can still be partial: when you compare totals, read them in the same moment.
- The pool connects to chains only while a UI page is subscribed. A background read with no page open can be stale.
- A lock row does not read its stored label: `democracy` reads "Governance" (`getLockTitle`). Copy the text from a snapshot. A TAO stake on the root subnet is not a lock row: it is a block of its own on the TAO page, named after its token (`SN0 | Root` on 2026-11-23).
- A row that can be staked (`TAO`, `testTAO`) shows `Stake` and `Unstake` buttons on its right side while hovered, and its accessible name gets shorter. A click on `Stake` opens a staking dialog (`#StakingModalDialog`) that covers the page: press `Escape`. A click on the row ref with no hover first opens the token page.
- Testnet tokens show under their account like mainnet tokens; they have no fiat value.
- The popup `#/portfolio` can open under a coachmark, "Expand has moved here", that points at the `Fullscreen` icon button in the "Total Portfolio" card. It covers the page, and the first click only closes it. A new install starts with it dismissed, but a profile from before the change, or one restored from an older backup, shows it once. `Got it`, `Escape` or a backdrop click dismisses it, and `app.dismissedCoachmarks` in `chrome.storage.local` then holds `popup_fullscreen_moved`. To show it again in a dev build: `sw-eval.mjs '(setAppSettings({ dismissedCoachmarks: [] }), 0)'`, then open the popup in a new tab: a page that already dismissed it keeps it hidden.
- The popup bottom nav reads `Portfolio`, `Earn`, `Swap`, `History`, `More`. `Swap` opens the swap modal ([Swap](./swap.md)); `Escape` closes it. The `Fullscreen` item is in the `More` drawer and in the "Total Portfolio" card, where a hover shows the tooltip "Open Talisman in a full tab".
