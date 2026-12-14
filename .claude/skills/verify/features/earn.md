# Earn and TAO dashboard

A user sees their staking and DeFi positions across accounts, finds opportunities, and follows Bittensor subnets. Staking, claiming and trading start from these pages. This recipe only reads and stops before a signature.

## Sub-features

- `earn-positions` lists the positions, each with its account, rate and value.
- `earn-position` opens one position, with its balance and claimable rewards.
- `earn-discover` lists opportunities with their rate.
- `tao-subnets` lists the Bittensor subnets with price, balance and score.
- `tao-subnet` opens one subnet, with its chart, a Buy and Sell form, and transactions.
- `tao-stake` opens the staking dialog from a subnet row, and its review step "Confirm Staking".
- `seek-fee-pill`: the `Talisman Fee` row of "Confirm Staking", "Confirm Buy" and "Confirm Sell" shows a fee discount pill only when an account of the wallet holds or stakes SEEK.

## How to get to it (user POV)

- Dashboard: `Earn` in the top nav. `#/earn` settles on `#/earn/positions`, with the tabs `Positions`, `Discover` and `Bittensor`.
- `Bittensor` opens `#/bittensor/subnets`, and a subnet row opens `#/bittensor/subnets/<netuid>`.

## Driving it with agent-browser

Preconditions:

- The wallet is unlocked. The positions steps need an account that stakes TAO on the root subnet: its row is `TAO Staking`, and its page shows "Claimable Rewards". A stake on another subnet is a row named after the subnet's token (`SN3 | Teutonic γ` on 2026-11-23: token names come from network data), and its page has no "Claimable Rewards". `Stake` needs a TAO balance.
- For the SEEK pill: read whether the wallet holds or stakes SEEK. A `SEEK Staking` row in Positions means it stakes some. With SEEK, the pill reads `<N>% Off Fees` when the SEEK tier and the subnet's own discount add up to more than zero, else `Get Discount` while the SEEK discount flag is on (the default), else no pill. A wallet staking less than the first tier (200 SEEK in the default config), or only holding SEEK, has a zero SEEK discount. Without SEEK, the row has no pill. One wallet shows one of these states only.
- For the risk drawer of the stake step: `sw-eval.mjs 'chrome.storage.local.get("app").then(({app}) => app.hideBittensorSubnetStakeWarning ?? false)'` prints `false`. With `true`, `Stake` opens the dialog with no drawer.

Steps:

- **Open the positions.** `ab tab new "$EXT/dashboard.html#/earn"`, `ab wait --text "All Accounts"`. The first render takes 15 seconds or more. The hash settles on `#/earn/positions`, and "DeFi Positions" lists the rows. Screenshot.
- **Open a position.** Click `TAO Staking` by its ref. The hash becomes `#/earn/positions/bittensor/<tokenId>/<address>`, where `<tokenId>` is `bittensor%3Asubstrate-dtao%3A0%3A<validator>` (subnet `0`, root), and the page shows "Staked balance" and "Claimable Rewards". `Claim` shows when the account can sign and has rewards to claim. Do not click `Claim`: it leads to a signature.
- **Discover.** Go back, `ab find role button click --name "Discover"`. The hash becomes `#/earn/discover`. The tokens the wallet holds come first, under the headers `Token`, `Eligible Assets` and `APY up to`: each row reads a token, a network, the balance and a bare `<rate>%`. The cards under "Discover Opportunities" follow, each with a token, a network and "Up to <rate>%".
- **Subnets.** `ab tab new "$EXT/dashboard.html#/bittensor/subnets"`, `ab wait --text "Teutonic"`. The table has the columns `SUBNET`, `PRICE`, `BALANCE`, `SCORE`, `STAKED`, `VOLUME`, `MCAP`, `EM.` and `7D PRICE`, and `Root` comes first. Screenshot.
- **Stake dialog.** `ab find role row hover --name "View subnet Teutonic"`, then click the row's `Stake` by its ref from a new snapshot. `#StakingModalDialog` opens with the drawer "Subnet Alpha Price Risk" over it: a `Don't show this again` checkbox, `Close` and `I Understand`. Leave the checkbox unticked: it hides the drawer for good. When the drawer opened, press `Escape` once: the drawer closes, and the dialog shows "Staking", with `Account`, `Select Subnet`, `Select Validator`, `Estimated Fee` and `Review`. Screenshot.
- **Review the stake.** `Account` starts on the wallet's first account that can stake and holds TAO, a quantum-resistant one on 2026-12-14: click it and pick `<sub1>` by its ref. Fill the amount field (placeholder `0`) with `0.003`. When the dialog reads "Minimum bond is <X> TAO", `Review` stays disabled: fill `<X>` instead, from an account that holds `<X>` plus the fee. An account with no stake on that subnet and validator needs a larger minimum than one that already stakes there: `0.003` worked on 2026-12-02 for `<sub1>`, which stakes on that subnet. When `Review` enables, click it. The dialog reads "Confirm Staking", with the account, subnet, validator, `MEV Shield`, `Estimated Fee` and `Talisman Fee`. With SEEK, a pill named `<N>% Off Fees` sits next to `Talisman Fee`: `ab snapshot -i -c` lists it as a button. Screenshot. Do not click `Stake`: it signs. Press `Escape` once: it closes the whole dialog.
- **One subnet.** Click the row `View subnet Teutonic` by its ref. The hash becomes `#/bittensor/subnets/3`. The page shows the price, the `Buy` and `Sell` tabs, and `My Transactions` and `All Transactions`. `Buy` stays disabled with no amount. Screenshot.

## Gotchas

- `Stake` and `Unstake` on a subnet row exist only while the row is hovered. A click on the row itself opens the subnet page.
- The `Root subnet` row is the exception: it always shows `Claim Rewards` and `More actions`, and a click on it leaves the hash on `#/bittensor/subnets`.
- In the dashboard, when the account can sign and has rewards to claim, the `TAO Staking` row has a round icon with no name next to it, with the tooltip "Claim". Click the row's name, not the icon.
- Real funds on mainnet: `Claim`, the row's "Claim" icon, `Claim Rewards`, `Buy` and `Sell` lead to a signature on a later confirm step. No step here clicks them. The `Review` of the `Stake` dialog only opens "Confirm Staking": the `Stake` button there signs.
- `Get Discount` and the hidden pill of a SEEK holder are from source, not driven.
- From source, not driven: staking or trading to a signature, Bittensor Testnet at `#/bittensor-testnet/subnets`, the popup Earn page, a group in the positions list that stays collapsed after you open a position, and `0.00%` for a validator without rewards.
