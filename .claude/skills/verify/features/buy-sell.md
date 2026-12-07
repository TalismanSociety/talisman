# Buy/Sell

A user buys a token with a fiat currency, or sells one for fiat, through Coinbase or Ramp. The wallet shows the providers' offers in a modal, and the purchase itself happens on the provider's site. This recipe stops before it leaves the wallet.

## Sub-features

- `ramps-buy` picks a fiat currency, a token and an amount, then lists the providers under `Provider`.
- `ramps-sell` swaps the two sides: `You send` a token, `You're receiving (estimate)` a fiat currency.
- `ramps-currency` lists the fiat currencies in "Select a currency", each with its flag. The flags are bundled in the extension: no flag is fetched from the network.

## How to get to it (user POV)

- Dashboard: `Buy/Sell` in the portfolio header. It is disabled when the selected account is a watched account.
- Popup: `More` → `Buy/Sell`. The modal opens over the popup page, which keeps its hash.
- From source, not driven: `Buy Crypto` on a token's page and in an empty portfolio.
- From source: every entry point hides when the `BUY_CRYPTO` feature flag is off. It is on by default.

## Driving it with agent-browser

Preconditions:

- The wallet holds at least one account that is not watched.
- `Continue to Buy` and `Continue to Sell` open the provider's site. No step here clicks them.

- **Open the modal.** `ab tab new "$EXT/dashboard.html#/portfolio/tokens"`, `ab wait --text "All Accounts"`, `ab find role button click --name "Buy/Sell"`, `ab wait --text "You pay"`. The modal is `#ramp-container`. It opens on `Buy`, with the wallet's currency already chosen when the providers support it: `USD` / `United States Dollar` in a USD profile. Screenshot.
- **Flags.** `ab eval '[...document.querySelectorAll("#ramp-container img")].filter((i) => i.src.startsWith("data:image/svg") && i.naturalWidth > 0).length'` is `1`: the currency button's flag, inlined in the bundle. Click the currency button by its ref from `ab snapshot -i -c -s '#ramp-container'`, then `ab wait --text "Select a currency"`. Each row shows a flag. The same read now counts that flag plus one per rendered row (15 on 2026-12-08), and `ab eval '[...document.querySelectorAll("img")].filter((i) => /iconify/.test(i.src)).length'` is `0`. Screenshot.
- **Pick a currency.** `ab fill '#ramp-container input[placeholder=Search]' EUR`, then click `EUR Euro` by its ref from `ab snapshot -i -c -s '#ramp-container'`. The form reads `EUR` / `Euro`.
- **Pick a token and an amount.** Click `Select token` by its ref, `ab wait --text "Select a token"`, and click a row by its ref, such as `ETH Ethereum Mainnet`. `ab fill '#ramp-container input[placeholder="100"]' 100`. After a few seconds, `ab eval 'document.querySelector("#ramp-container").innerText'` reads the rate (`1 ETH ≈ $…`) and lists `Provider` with `Coinbase` and `Ramp`, each with its offer or the reason it has none. Screenshot.
- **Sell.** Click `Sell` by its ref. The form reads `You send` with the token and `You're receiving (estimate)` with the currency and its flag. `Escape` closes the modal.

## Gotchas

- The page behind the modal has its own `Search` field, and `ab find placeholder "Search"` fills that one: scope to `#ramp-container`. For the same reason, take refs from `ab snapshot -i -c -s '#ramp-container'`.
- Each provider can refuse the region the run comes from. On 2026-12-08 both read "This service is not available in your region yet.", so no offer was driven. A run from a supported region sees the offers.
- From source, not driven: `Continue to Buy` and `Continue to Sell`, which leave the wallet for the provider's site.
