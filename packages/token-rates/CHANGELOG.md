# @talismn/token-rates

## 4.1.0

### Minor Changes

- 953d71f: Add `getGammaTokenRates`, which prices gamma credits at their 1 USD face value, converted to each currency with the network's native token rates.

### Patch Changes

- Updated dependencies [953d71f]
- Updated dependencies [953d71f]
- Updated dependencies [953d71f]
  - @talismn/chaindata-provider@2.6.0
  - @talismn/chain-connectors@1.2.0

## 4.0.13

### Patch Changes

- 3239c34: Tests resolve workspace dependencies through their source exports.
- Updated dependencies [c3e35be]
- Updated dependencies [e56e834]
- Updated dependencies [78202a7]
- Updated dependencies [3239c34]
  - @talismn/chain-connectors@1.1.6
  - @talismn/chaindata-provider@2.5.2
  - @talismn/util@2.3.2

## 4.0.12

### Patch Changes

- Updated dependencies [fc8773d]
  - @talismn/util@2.3.1
  - @talismn/chain-connectors@1.1.5
  - @talismn/chaindata-provider@2.5.1

## 4.0.11

### Patch Changes

- Updated dependencies [e42029a]
- Updated dependencies [83b34df]
- Updated dependencies [83b34df]
- Updated dependencies [28ef488]
  - @talismn/chaindata-provider@2.5.0
  - @talismn/util@2.3.0
  - @talismn/chain-connectors@1.1.4

## 4.0.10

### Patch Changes

- Updated dependencies [74350e8]
- Updated dependencies [59f54af]
- Updated dependencies [59f54af]
- Updated dependencies [bd18aa5]
- Updated dependencies [4ab1154]
- Updated dependencies [97bf27f]
- Updated dependencies [3466c0d]
- Updated dependencies [534b1a0]
  - @talismn/chain-connectors@1.1.3
  - @talismn/chaindata-provider@2.4.0
  - @talismn/util@2.2.0

## 4.0.9

### Patch Changes

- Updated dependencies [9b12c38]
  - @talismn/chaindata-provider@2.3.2
  - @talismn/chain-connectors@1.1.2

## 4.0.8

### Patch Changes

- 0367860: the 24h change of a token's TAO rate is worked out from the USD changes as percents, as the coins api reports them, instead of as fractions
- Updated dependencies [bfc3a21]
- Updated dependencies [7bcc1a5]
- Updated dependencies [9bbf6c8]
- Updated dependencies [a400d62]
  - @talismn/chain-connectors@1.1.1
  - @talismn/chaindata-provider@2.3.1

## 4.0.7

### Patch Changes

- 407bf8c: Remove redundant tests and speed up slow ones
- Updated dependencies [2c14284]
- Updated dependencies [6b69acf]
- Updated dependencies [6b69acf]
- Updated dependencies [407bf8c]
- Updated dependencies [5429562]
- Updated dependencies [2fc7785]
- Updated dependencies [407bf8c]
- Updated dependencies [c45cff8]
  - @talismn/chain-connectors@1.1.0
  - @talismn/chaindata-provider@2.3.0
  - @talismn/util@2.1.1

## 4.0.6

### Patch Changes

- Updated dependencies [73ef02d]
- Updated dependencies [d583bf8]
  - @talismn/chaindata-provider@2.2.0
  - @talismn/chain-connectors@1.0.6

## 4.0.5

### Patch Changes

- a9ebed5: add package descriptions and update READMEs
- Updated dependencies [eaef963]
- Updated dependencies [9ff568c]
- Updated dependencies [24d5545]
- Updated dependencies [9ff568c]
- Updated dependencies [d779652]
- Updated dependencies [a9ebed5]
- Updated dependencies [5c2938e]
- Updated dependencies [bf998fe]
- Updated dependencies [f029165]
  - @talismn/chain-connectors@1.0.5
  - @talismn/chaindata-provider@2.1.0
  - @talismn/util@2.1.0

## 4.0.4

### Patch Changes

- Updated dependencies [cab105b]
- Updated dependencies [724a30e]
- Updated dependencies [d3dcfc4]
  - @talismn/chain-connectors@1.0.4
  - @talismn/chaindata-provider@2.0.4

## 4.0.3

### Patch Changes

- Updated dependencies [67dab7c]
- Updated dependencies [ba2381a]
- Updated dependencies [65d5779]
- Updated dependencies [57a9865]
- Updated dependencies [e61425b]
- Updated dependencies [563c594]
- Updated dependencies [dde2de8]
  - @talismn/chaindata-provider@2.0.3
  - @talismn/util@2.0.1
  - @talismn/chain-connectors@1.0.3

## 4.0.2

### Patch Changes

- Updated dependencies [aa5a15e]
- Updated dependencies [88f2fca]
- Updated dependencies [8cb6e95]
  - @talismn/chaindata-provider@2.0.2
  - @talismn/chain-connectors@1.0.2

## 4.0.1

### Patch Changes

- 632b9bd: allow taoDataApiUrl: null in fetchDTaoTokenRates to skip the tao-data 24h-change fetch
- Updated dependencies [2d5885d]
- Updated dependencies [de382f6]
  - @talismn/chaindata-provider@2.0.1
  - @talismn/chain-connectors@1.0.1

## 4.0.0

### Major Changes

- f0abc19: Relicense: packages move from GPL-3.0-or-later to the Talisman Licence, except `@talismn/orb`, which moves to MIT.

### Minor Changes

- 5c5aa09: Consolidate bittensor dtao (subnet alpha) token pricing into the token-rates layer

  - `@talismn/token-rates`: new `fetchDTaoTokenRates` — fetches subnet pool prices (chain state_call via an injected connector) and 24h changes (tao-data api via an injected fetch) and computes per-tokenId rates for subnet alpha tokens, with keep-last-on-failure semantics; new `getDTaoTokenRates` — the underlying rate math (moved from `@talismn/balances`). Hosts stay responsible for when to call and how to merge/persist
  - `@talismn/balances`: dtao pricing removed from the balances layer — `Balance.rates` resolves dtao tokens from the hydrated tokenRates list like any other token; `scaledAlphaPrice` is no longer fetched per poll nor stamped on balance meta (balances stay reference-stable across pool price moves); `SubDTaoBalanceMeta` narrowed to `{ convictionLock? }`; `getDTaoTokenRates` and `getScaledAlphaPrice` exports removed; `calculatePendingRootClaimable` loses its price param

### Patch Changes

- 24fee4e: Upgrade to typescript 7, switch build tool from tsup to tsdown
- Updated dependencies [253ca85]
- Updated dependencies [c714f08]
- Updated dependencies [bd1581b]
- Updated dependencies [4f1ba49]
- Updated dependencies [8939669]
- Updated dependencies [187a064]
- Updated dependencies [4f1ba49]
- Updated dependencies [f0abc19]
- Updated dependencies [921aee5]
- Updated dependencies [dccbbf8]
- Updated dependencies [82ba63a]
- Updated dependencies [ffc679c]
- Updated dependencies [24fee4e]
  - @talismn/util@2.0.0
  - @talismn/chain-connectors@1.0.0
  - @talismn/chaindata-provider@2.0.0

## 3.0.23

### Patch Changes

- Updated dependencies [3107f1b]
- Updated dependencies [1e434d5]
  - @talismn/chaindata-provider@1.5.1

## 3.0.22

### Patch Changes

- 9aa9c72: build with typescript 6 (dev tooling). crypto/keyring type-compat fixes are byte-identical with no behaviour change
- Updated dependencies [bc509f5]
- Updated dependencies [0a94c4b]
- Updated dependencies [b9f92ab]
- Updated dependencies [ee110a0]
- Updated dependencies [5133bff]
- Updated dependencies [9aa9c72]
- Updated dependencies [7d99a0a]
- Updated dependencies [bbf4fca]
  - @talismn/chaindata-provider@1.5.0

## 3.0.21

### Patch Changes

- Updated dependencies [9bb4b12]
- Updated dependencies [81a539b]
- Updated dependencies [0738101]
- Updated dependencies [f7ff987]
- Updated dependencies [a02eefe]
  - @talismn/chaindata-provider@1.4.0

## 3.0.20

### Patch Changes

- Updated dependencies [c83c063]
- Updated dependencies [c83c063]
- Updated dependencies [b3e61b3]
- Updated dependencies [2bdb305]
- Updated dependencies [95118f2]
  - @talismn/chaindata-provider@1.3.9

## 3.0.19

### Patch Changes

- Updated dependencies [185c24f]
  - @talismn/chaindata-provider@1.3.8

## 3.0.18

### Patch Changes

- 6d4ee42: performance improvements + new tests
- Updated dependencies [6d4ee42]
- Updated dependencies [e1a736f]
- Updated dependencies [6577dce]
- Updated dependencies [7609ac1]
- Updated dependencies [9929e2d]
- Updated dependencies [6d4ee42]
  - @talismn/chaindata-provider@1.3.7

## 3.0.17

### Patch Changes

- e70d6e6: fix: github url
- Updated dependencies [2dd2339]
- Updated dependencies [e70d6e6]
  - @talismn/chaindata-provider@1.3.6

## 3.0.16

### Patch Changes

- dd51038: apply biome lint suggestions
- bd74d55: github url in package.json
- 1977d5d: fix typescript config for tests
- 250839f: migration from preconstruct to tsup
- 250839f: migrate eslint+prettier to biome
- Updated dependencies [d3a5a3a]
- Updated dependencies [dd51038]
- Updated dependencies [b1c3d0c]
- Updated dependencies [f6210b4]
- Updated dependencies [bd74d55]
- Updated dependencies [1977d5d]
- Updated dependencies [250839f]
- Updated dependencies [250839f]
  - @talismn/chaindata-provider@1.3.5

## 3.0.15

### Patch Changes

- Updated dependencies [332e20f]
  - @talismn/chaindata-provider@1.3.4

## 3.0.14

### Patch Changes

- Updated dependencies [87f53ed]
- Updated dependencies [4bb06de]
  - @talismn/chaindata-provider@1.3.3

## 3.0.13

### Patch Changes

- Updated dependencies [0f26ccd]
  - @talismn/chaindata-provider@1.3.2

## 3.0.12

### Patch Changes

- Updated dependencies [7deed17]
- Updated dependencies [2c395d3]
- Updated dependencies [9b5618c]
  - @talismn/chaindata-provider@1.3.1

## 3.0.11

### Patch Changes

- Updated dependencies [927f797]
- Updated dependencies [f603f41]
- Updated dependencies [e1e20e5]
- Updated dependencies [4d24072]
- Updated dependencies [1f4146c]
  - @talismn/chaindata-provider@1.3.0

## 3.0.10

### Patch Changes

- 72a1fa6: fix: tao <> tao rate
- Updated dependencies [c883b67]
- Updated dependencies [75fb494]
- Updated dependencies [165749d]
  - @talismn/chaindata-provider@1.2.0

## 3.0.9

### Patch Changes

- Updated dependencies [8266e9c]
- Updated dependencies [ceaf004]
  - @talismn/chaindata-provider@1.1.6

## 3.0.8

### Patch Changes

- Updated dependencies [695a4a9]
- Updated dependencies [af411b9]
- Updated dependencies [4493b28]
  - @talismn/chaindata-provider@1.1.5

## 3.0.7

### Patch Changes

- 72acc04: chore: tidied up tsconfig.json
- Updated dependencies [72acc04]
  - @talismn/chaindata-provider@1.1.4

## 3.0.6

### Patch Changes

- Updated dependencies [cc3fa02]
- Updated dependencies [f2d3cf5]
  - @talismn/chaindata-provider@1.1.3

## 3.0.5

### Patch Changes

- e399b86: chore: bump min nodejs version to 20
- Updated dependencies [0d38ece]
- Updated dependencies [e399b86]
  - @talismn/chaindata-provider@1.1.2

## 3.0.4

### Patch Changes

- Updated dependencies [9869029]
  - @talismn/chaindata-provider@1.1.1

## 3.0.3

### Patch Changes

- Updated dependencies [7b41204]
- Updated dependencies [f5e2f60]
- Updated dependencies [0c9b3c7]
- Updated dependencies [8a31f57]
- Updated dependencies [f0a103b]
- Updated dependencies [a922bed]
- Updated dependencies [f0a103b]
  - @talismn/chaindata-provider@1.1.0

## 3.0.2

### Patch Changes

- Updated dependencies [b2d069a]
- Updated dependencies [8b4d4ac]
  - @talismn/chaindata-provider@1.0.2

## 3.0.1

### Patch Changes

- Updated dependencies [0ce0a11]
  - @talismn/chaindata-provider@1.0.1

## 3.0.0

### Major Changes

- d2071a1: BREAKING: chaindata v4

### Patch Changes

- Updated dependencies [411726c]
- Updated dependencies [d2071a1]
- Updated dependencies [411726c]
- Updated dependencies [002af50]
- Updated dependencies [d2071a1]
- Updated dependencies [4008626]
- Updated dependencies [0ff2f9d]
  - @talismn/chaindata-provider@1.0.0

## 2.0.12

### Patch Changes

- Updated dependencies [f39d58e]
- Updated dependencies [f9cfd27]
- Updated dependencies [21bec07]
  - @talismn/chaindata-provider@0.11.1

## 2.0.11

### Patch Changes

- Updated dependencies [ecd5c7a]
  - @talismn/chaindata-provider@0.11.0

## 2.0.10

### Patch Changes

- @talismn/chaindata-provider@0.10.9

## 2.0.9

### Patch Changes

- Updated dependencies [cb55639]
  - @talismn/chaindata-provider@0.10.8

## 2.0.8

### Patch Changes

- Updated dependencies [719c548]
  - @talismn/chaindata-provider@0.10.7

## 2.0.7

### Patch Changes

- Updated dependencies [3255efb]
  - @talismn/chaindata-provider@0.10.6

## 2.0.6

### Patch Changes

- Updated dependencies [729c4e4]
  - @talismn/chaindata-provider@0.10.5

## 2.0.5

### Patch Changes

- f9cf545: fix: never show NaN tao price
- Updated dependencies [16cb27c]
  - @talismn/chaindata-provider@0.10.4

## 2.0.4

### Patch Changes

- 3177848: feat: vs TAO currency
- Updated dependencies [794cd6c]
  - @talismn/chaindata-provider@0.10.3

## 2.0.3

### Patch Changes

- @talismn/chaindata-provider@0.10.2

## 2.0.2

### Patch Changes

- Updated dependencies [a9b71ff]
- Updated dependencies [b447fbf]
  - @talismn/chaindata-provider@0.10.1

## 2.0.1

### Patch Changes

- a16afbc: fix: use new token-rates api
- Updated dependencies [6c25807]
- Updated dependencies [ee16dc6]
  - @talismn/chaindata-provider@0.10.0

## 2.0.0

### Major Changes

- 71f6dbd: BREAKING: fetchTokenRates signature to specify currencies

### Patch Changes

- Updated dependencies [ae7f0ac]
- Updated dependencies [71f6dbd]
  - @talismn/chaindata-provider@0.9.0

## 1.0.4

### Patch Changes

- Updated dependencies [0357a93]
  - @talismn/chaindata-provider@0.8.4

## 1.0.3

### Patch Changes

- Updated dependencies [5f29d37]
  - @talismn/chaindata-provider@0.8.3

## 1.0.2

### Patch Changes

- Updated dependencies [bcf9520]
  - @talismn/chaindata-provider@0.8.2

## 1.0.1

### Patch Changes

- Updated dependencies [e83310e]
  - @talismn/chaindata-provider@0.8.1

## 1.0.0

### Major Changes

- 84dd6ac: BREAKING - add market cap and 24h change

### Minor Changes

- 123647e: - Additional currencies support for token rate
  - New Dollar sign icon
- 123647e: Add extra currency options
- 6489a32: config object for fetchTokenRates method

### Patch Changes

- d981017: Prevent excessive coingecko url length
- 64e4344: bump deps
- a25771e: prettier fix
- c4d5967: bump typescript version
- 620b7eb: Dependency updates
- 88e86c6: feat: added more fiat currencies
- afb0284: feat: upgraded @talismn/balances-react to support new chaindata
- 05ca588: feat: migrated to pnpm
- 4b830e8: Update for extension manifest v3
- f5eab24: sort tokenIds in coingecko requests
- Updated dependencies [42567c0]
- Updated dependencies [0339e5e]
- Updated dependencies [2ef26d2]
- Updated dependencies [e4c41df]
- Updated dependencies [5d833e8]
- Updated dependencies [03939d5]
- Updated dependencies [1e77eeb]
- Updated dependencies [d2ccdaf]
- Updated dependencies [64e4344]
- Updated dependencies [fdc3740]
- Updated dependencies [5048f86]
- Updated dependencies [c8a27b3]
- Updated dependencies [d20764a]
- Updated dependencies [a25771e]
- Updated dependencies [5a54fd6]
- Updated dependencies [f926b14]
- Updated dependencies [603bc1e]
- Updated dependencies [89e7b6b]
- Updated dependencies [97c8cda]
- Updated dependencies [66a31f4]
- Updated dependencies [ade2908]
- Updated dependencies [c4d5967]
- Updated dependencies [f2f68f3]
- Updated dependencies [d58d1a2]
- Updated dependencies [d257ab5]
- Updated dependencies [776432e]
- Updated dependencies [2c865c4]
- Updated dependencies [b024b64]
- Updated dependencies [ea4d120]
- Updated dependencies [23f0d3a]
- Updated dependencies [620b7eb]
- Updated dependencies [dc0eaeb]
- Updated dependencies [14483ac]
- Updated dependencies [48c7374]
- Updated dependencies [b6f986f]
- Updated dependencies [114d885]
- Updated dependencies [5aadf99]
- Updated dependencies [fd7f109]
- Updated dependencies [fdc3740]
- Updated dependencies [b5a3f7d]
- Updated dependencies [4cace80]
- Updated dependencies [d981017]
- Updated dependencies [0f4def6]
- Updated dependencies [afb0284]
- Updated dependencies [d257ab5]
- Updated dependencies [1a8818a]
- Updated dependencies [65fbb98]
- Updated dependencies [fe275d9]
- Updated dependencies [6d9e378]
- Updated dependencies [05ca588]
- Updated dependencies [4b830e8]
- Updated dependencies [d2fdbba]
- Updated dependencies [1da5992]
- Updated dependencies [fdc3740]
  - @talismn/chaindata-provider@0.8.0

## 0.2.0

### Minor Changes

- b920ab98: Added GPL licence

### Patch Changes

- 3c1a8b10: Dependency updates
- Updated dependencies [3c1a8b10]
- Updated dependencies [b920ab98]
  - @talismn/chaindata-provider@0.7.0

## 0.1.18

### Patch Changes

- @talismn/chaindata-provider@0.6.0

## 0.1.17

### Patch Changes

- Updated dependencies [1a2fdc73]
  - @talismn/chaindata-provider@0.5.0

## 0.1.16

### Patch Changes

- f7aca48b: eslint rules
- 01bf239b: fix: packages publishing with incorrect interdependency versions
- Updated dependencies [f7aca48b]
- Updated dependencies [48f0222e]
- Updated dependencies [01bf239b]
  - @talismn/chaindata-provider@0.4.4

## 0.1.15

### Patch Changes

- 6643a4e4: fix: tokenRates in @talismn/balances-react
- Updated dependencies [79f6ccf6]
- Updated dependencies [c24dc1fb]
  - @talismn/chaindata-provider@0.4.3

## 0.1.14

### Patch Changes

- @talismn/chaindata-provider@0.4.2

## 0.1.13

### Patch Changes

- 8adc7f06: feat: switched build tool to preconstruct
- Updated dependencies [8adc7f06]
  - @talismn/chaindata-provider@0.4.1

## 0.1.12

### Patch Changes

- 4aa691d: feat: new balance modules
- Updated dependencies [4aa691d]
  - @talismn/chaindata-provider@0.2.1

## 0.1.11

### Patch Changes

- @talismn/chaindata-provider@0.2.0

## 0.1.10

### Patch Changes

- fix: a variety of improvements from the wallet integration
- Updated dependencies
  - @talismn/chaindata-provider@0.1.10

## 0.1.9

### Patch Changes

- Updated dependencies [8ecb8214]
  - @talismn/chaindata-provider@0.1.9

## 0.1.8

### Patch Changes

- @talismn/chaindata-provider@0.1.8

## 0.1.7

### Patch Changes

- db04d0d: fix: missing token rates and empty token rates requests
  - @talismn/chaindata-provider@0.1.7

## 0.1.6

### Patch Changes

- ca50757: feat: implemented token fiat rates in @talismn/balances
- Updated dependencies [ca50757]
  - @talismn/chaindata-provider@0.1.6

## 0.1.5

### Patch Changes

- Updated dependencies [d66c5bc]
  - @talismn/chaindata-provider@0.1.5

## 0.1.4

### Patch Changes

- @talismn/chaindata-provider@0.1.4

## 0.1.3

### Patch Changes

- Updated dependencies [d5f69f7]
  - @talismn/chaindata-provider@0.1.3

## 0.1.2

### Patch Changes

- 5af305c: switched build output from esm to commonjs for ecosystem compatibility
- Updated dependencies [5af305c]
  - @talismn/chaindata-provider@0.1.2

## 0.1.1

### Patch Changes

- Fixed publish config
- Updated dependencies
  - @talismn/chaindata-provider@0.1.1

## 0.1.0

### Minor Changes

- 43c1a3a: Initial release

### Patch Changes

- Updated dependencies [43c1a3a]
  - @talismn/chaindata-provider@0.1.0
