# @talismn/chaindata-provider

## 2.6.0

### Minor Changes

- 953d71f: Add the `substrate-gamma` token type for Bittensor gamma credits, one token per subnet. `subnetSymbol` holds the subnet's alpha symbol.
- 953d71f: Read chaindata from pub/v16, and register the `substrate-gamma` balance module for Bittensor gamma credits

## 2.5.2

### Patch Changes

- e56e834: bump dependencies
- 78202a7: generate init data
- 3239c34: Tests resolve workspace dependencies through their source exports.
- Updated dependencies [e56e834]
  - @talismn/util@2.3.2

## 2.5.1

### Patch Changes

- Updated dependencies [fc8773d]
  - @talismn/util@2.3.1

## 2.5.0

### Minor Changes

- 28ef488: `syncDynamicTokens` reads the token map once instead of once per dynamic token: with the full chaindata (about 38,000 tokens) and 100 dtao positions, a call takes about 0.3s instead of 24s. It rewrites a per-hotkey dtao token only when its symbol, name, logo or subnet name differs from its subnet's token, so a subnet token without a logo no longer causes a write on every call. The sync itself is exported as `getSyncedDynamicTokens`, for hosts that seed their tokens from storage before a `ChaindataProvider` is running.

### Patch Changes

- e42029a: generate init data
- Updated dependencies [83b34df]
- Updated dependencies [83b34df]
  - @talismn/util@2.3.0

## 2.4.0

### Minor Changes

- 59f54af: networks in a chaindata file keep only their https:// and wss:// RPCs, and Solana addresses must decode to 32 bytes

### Patch Changes

- 74350e8: bump dependencies
- 59f54af: the default chaindata file falls back to jsdelivr when raw.githubusercontent.com is unreachable or answers with a 5xx, 429 or 403, and no longer on a 404
- 3466c0d: Support Hydration Explorer account, extrinsic and block links at hydration-explorer.neckwork.net.
- 534b1a0: Support Vara Explorer account, extrinsic and block links at explorer.vara.network.
- Updated dependencies [74350e8]
- Updated dependencies [bd18aa5]
- Updated dependencies [4ab1154]
- Updated dependencies [97bf27f]
  - @talismn/util@2.2.0

## 2.3.2

### Patch Changes

- 9b12c38: generate init data

## 2.3.1

### Patch Changes

- a400d62: registerDynamicTokens ignores Solana tokens that are already in the curated chaindata

## 2.3.0

### Minor Changes

- 6b69acf: Read chaindata from pub/v15
- 6b69acf: Report the EVM mirror balance of substrate accounts as withdrawable on networks with `hasFrontierMirrorWithdraw`

### Patch Changes

- 5429562: generate init data
- 407bf8c: Remove redundant tests and speed up slow ones
- Updated dependencies [407bf8c]
- Updated dependencies [407bf8c]
- Updated dependencies [c45cff8]
  - @talismn/util@2.1.1

## 2.2.0

### Minor Changes

- 73ef02d: add a chaindata$ option to ChaindataProvider to replace the default chaindata with your own object or observable, export getRemoteChaindata$, DEFAULT_CHAINDATA_URL and the ChaindataFile type, and retry the chaindata download after a failure

### Patch Changes

- d583bf8: generate init data

## 2.1.0

### Minor Changes

- 24d5545: add getBlockExplorerUrl (first block explorer url of a network, or null) and isAccountPlatformCompatibleWithNetwork; @talismn/balances uses it instead of its own copy

### Patch Changes

- 9ff568c: use isAbortError from @talismn/util
- d779652: generate init data
- a9ebed5: add package descriptions and update READMEs
- Updated dependencies [9ff568c]
- Updated dependencies [a9ebed5]
- Updated dependencies [5c2938e]
- Updated dependencies [bf998fe]
- Updated dependencies [f029165]
  - @talismn/util@2.1.0

## 2.0.4

### Patch Changes

- cab105b: Bump viem, @solana/kit, zod, dexie and @metaplex-foundation/umi
- 724a30e: read Bittensor claimable rewards from the spec 468 claim preview api (redeemable amount, dust rows excluded); chaindata pub folder bumped to v14 for the minimetadata change
- d3dcfc4: generate init data

## 2.0.3

### Patch Changes

- 67dab7c: Resolve Bittensor EVM explorer links (evm.taostats.io, bittensor.ai/explorer/evm)
- ba2381a: Bump dev tooling dependencies
- 65d5779: Bump bignumber.js, dexie, zod, react-icons, color and p-queue
- dde2de8: generate init data
- Updated dependencies [ba2381a]
- Updated dependencies [65d5779]
  - @talismn/util@2.0.1

## 2.0.2

### Patch Changes

- aa5a15e: Add `getGithubBittensorHotkeyAssetUrl` to resolve chaindata's Bittensor hotkey logo assets
- 88f2fca: Derive block explorer labels from a brand allowlist and support bittensor.ai explorer routes
- 8cb6e95: generate init data

## 2.0.1

### Patch Changes

- 2d5885d: surface Bittensor beta-basket claimable rewards on root staking balances and expose the root-stake hold window (spec 441); chaindata pub folder bumped to v13 for the minimetadata additions
- de382f6: generate init data

## 2.0.0

### Major Changes

- f0abc19: Relicense: packages move from GPL-3.0-or-later to the Talisman Licence, except `@talismn/orb`, which moves to MIT.

### Patch Changes

- c714f08: Bump patch/minor dependencies (eventemitter3, dexie, react-icons)
- bd1581b: Serialize dynamic-token writes: concurrent `registerDynamicTokens`/`syncDynamicTokens` calls interleaved their read-merge-write cycles, so a later write could silently drop tokens the earlier one just added — visible as dTAO (and SPL) balances flickering in and out of the portfolio while balance modules register tokens concurrently (e.g. during the post-restore discovery storm).
- 4f1ba49: feat: balances chunking
- dccbbf8: Fix subscan transaction links (use `/extrinsic/` instead of `/tx/`)
- 82ba63a: generate init data
- ffc679c: Add throw-safe isTokenIdOfType / isTokenIdInTypes token id type checks
- 24fee4e: Upgrade to typescript 7, switch build tool from tsup to tsdown
- Updated dependencies [253ca85]
- Updated dependencies [4f1ba49]
- Updated dependencies [187a064]
- Updated dependencies [4f1ba49]
- Updated dependencies [f0abc19]
- Updated dependencies [24fee4e]
  - @talismn/util@2.0.0

## 1.5.1

### Patch Changes

- 3107f1b: generate init data
- 1e434d5: chaindata v12

## 1.5.0

### Minor Changes

- 0a94c4b: bump dependencies
- 5133bff: minimetadata v11 - dtao conviction locks

  conviction locks are reported on the subnet's base (hotkey-less) token balance, as on-chain they constrain the coldkey's total alpha on the subnet rather than a specific staking position. The lock surfaces in the balance's locked amount but does not reduce its available/transferable amount (the locked stake remains transferable via transfer_stake), and `findDTaoConvictionLock` is exposed to read a balance's conviction lock

- bbf4fca: bump dependencies

### Patch Changes

- bc509f5: generate init data
- b9f92ab: init data
- ee110a0: update chaindata fallback url
- 9aa9c72: build with typescript 6 (dev tooling). crypto/keyring type-compat fixes are byte-identical with no behaviour change
- 7d99a0a: init data
- Updated dependencies [91cdabe]
- Updated dependencies [c6ffb9c]
- Updated dependencies [0a94c4b]
- Updated dependencies [aa5e55b]
- Updated dependencies [9aa9c72]
- Updated dependencies [bbf4fca]
  - @talismn/util@1.1.0

## 1.4.0

### Minor Changes

- f7ff987: token 2022

### Patch Changes

- 9bb4b12: generate init data
- 81a539b: init data
- 0738101: generate init data
- a02eefe: init data

## 1.3.9

### Patch Changes

- c83c063: support for explorers with a pathname in the url
- c83c063: fix: explicit vitest imports
- b3e61b3: init data
- 2bdb305: format init data with biome
- 95118f2: explorer url adjustments
- Updated dependencies [c83c063]
  - @talismn/util@1.0.1

## 1.3.8

### Patch Changes

- 185c24f: init data

## 1.3.7

### Patch Changes

- 6d4ee42: performance improvements + new tests
- e1a736f: cleanup dead code and exports
- 6577dce: init data
- 7609ac1: update readme
- 9929e2d: performance log
- 6d4ee42: improve performance
- Updated dependencies [51e0da6]
- Updated dependencies [19fd19d]
  - @talismn/util@1.0.0

## 1.3.6

### Patch Changes

- 2dd2339: generate init data
- e70d6e6: fix: github url
- Updated dependencies [e70d6e6]
- Updated dependencies [e70d6e6]
  - @talismn/util@0.5.8

## 1.3.5

### Patch Changes

- d3a5a3a: update init data
- dd51038: apply biome lint suggestions
- b1c3d0c: fix subscan acount links
- f6210b4: taostats transaction url pattern
- bd74d55: github url in package.json
- 1977d5d: fix typescript config for tests
- 250839f: migration from preconstruct to tsup
- 250839f: migrate eslint+prettier to biome
- Updated dependencies [8faa23a]
- Updated dependencies [dd51038]
- Updated dependencies [bd74d55]
- Updated dependencies [1977d5d]
- Updated dependencies [250839f]
- Updated dependencies [250839f]
  - @talismn/util@0.5.7

## 1.3.4

### Patch Changes

- 332e20f: minimetadata v9

## 1.3.3

### Patch Changes

- 87f53ed: prepare release (gen init data)
- 4bb06de: generate init data

## 1.3.2

### Patch Changes

- 0f26ccd: init data

## 1.3.1

### Patch Changes

- 7deed17: generate init data
- 2c395d3: init data
- 9b5618c: init chain data
- Updated dependencies [05e1e30]
  - @talismn/util@0.5.6

## 1.3.0

### Minor Changes

- 4d24072: chaindata v7 (isTransferable on substrate-dtao tokens)

### Patch Changes

- 927f797: generate init data
- f603f41: fix taostats urls
- e1e20e5: update init data
- 1f4146c: remove aleph-zero from init data

## 1.2.0

### Minor Changes

- 75fb494: dtao tokens and balance modules

### Patch Changes

- c883b67: generate init data
- 165749d: update init data

## 1.1.6

### Patch Changes

- 8266e9c: init data
- ceaf004: init chaindata

## 1.1.5

### Patch Changes

- 695a4a9: init data
- af411b9: init chaindata
- 4493b28: init data
- Updated dependencies [1cb2c51]
  - @talismn/util@0.5.5

## 1.1.4

### Patch Changes

- 72acc04: chore: tidied up tsconfig.json
- Updated dependencies [72acc04]
  - @talismn/util@0.5.4

## 1.1.3

### Patch Changes

- cc3fa02: generate init data
- f2d3cf5: pin @types/lodash-es version
- Updated dependencies [f2d3cf5]
- Updated dependencies [f2d3cf5]
  - @talismn/util@0.5.3

## 1.1.2

### Patch Changes

- 0d38ece: generate init data
- e399b86: chore: bump min nodejs version to 20
- Updated dependencies [e399b86]
  - @talismn/util@0.5.2

## 1.1.1

### Patch Changes

- 9869029: generate init data

## 1.1.0

### Minor Changes

- f0a103b: add getBlockExplorerUrls and getBlockExplorerLabel

### Patch Changes

- 7b41204: update init data
- f5e2f60: chore: updated types & added sync hook for wallet swaps
- 0c9b3c7: generate init data
- 8a31f57: generate init data
- a922bed: feat: swappable chaindata storage
- f0a103b: feat: updates for solana
- Updated dependencies [dfe2992]
- Updated dependencies [a922bed]
- Updated dependencies [f0a103b]
  - @talismn/util@0.5.1

## 1.0.2

### Patch Changes

- b2d069a: chore: zod compat with latest version
- 8b4d4ac: generate init data

## 1.0.1

### Patch Changes

- 0ce0a11: generate init data

## 1.0.0

### Major Changes

- d2071a1: BREAKING: chaindata v4

### Minor Changes

- 411726c: new balance modules
- 411726c: add hydration module
- d2071a1: removed support for onfinality api keys

### Patch Changes

- 002af50: add missing exports
- 4008626: pin minimetadata version
- 0ff2f9d: generate init data

## 0.11.1

### Patch Changes

- f39d58e: generate init data
- f9cfd27: generate init data
- 21bec07: chore: added blockExplorerUrls to Chain.ts

## 0.11.0

### Minor Changes

- ecd5c7a: feat: chaindata v3

## 0.10.9

## 0.10.8

### Patch Changes

- cb55639: generate init data

## 0.10.7

### Patch Changes

- 719c548: generate init data

## 0.10.6

### Patch Changes

- 3255efb: chore: generate init data

## 0.10.5

### Patch Changes

- 729c4e4: generate init data

## 0.10.4

### Patch Changes

- 16cb27c: generate init data

## 0.10.3

### Patch Changes

- 794cd6c: generate init data

## 0.10.2

## 0.10.1

### Patch Changes

- a9b71ff: generate init data
- b447fbf: chore: add SimpleEvmNetworkList

## 0.10.0

### Minor Changes

- ee16dc6: feat: preserveGasEstimate on EvmNetwork

### Patch Changes

- 6c25807: generate init data

## 0.9.0

### Minor Changes

- 71f6dbd: deprecate sortIndex properties

### Patch Changes

- ae7f0ac: generate init data

## 0.8.4

### Patch Changes

- 0357a93: generate init data

## 0.8.3

### Patch Changes

- 5f29d37: generate init data

## 0.8.2

### Patch Changes

- bcf9520: generate init data

## 0.8.1

### Patch Changes

- e83310e: generate init data

## 0.8.0

### Minor Changes

- e4c41df: new noDiscovery property on tokens
- fdc3740: bump viem
- 97c8cda: remove symbol from native token ids
- f2f68f3: oldPrefix property on Chain
- d257ab5: feat: l2FeeType and feeType on EvmNetworks
- 48c7374: feat: ledger generic app
- fdc3740: add erc20aggregator on EvmNetwork
- d257ab5: chore: bump viem
- 65fbb98: feat: signedExtensions and registryTypes on Chain type
- d2fdbba: deprecated get entity with an object filter
  added chainByGenesisHash method
- 1da5992: feat: forceScan flag on EvmNetwork
- fdc3740: fix: update balancesConfig on custom evm networks when hydrating

### Patch Changes

- 42567c0: fix: support `Fungible` available balance calculation
- 0339e5e: Prevent Dexie errors
- 2ef26d2: Ensure Dexie async methods all awaited
- 5d833e8: chore: small cleanup of ChaindataProviderExtension method names
- 03939d5: fix: added githubUnknownChainLogoUrl
- 1e77eeb: fix: moved net into its own submodule for easier mocking
- d2ccdaf: fix: balance subscriptions never update registry cache with new metadata
- 64e4344: bump deps
- 5048f86: Update init data
- c8a27b3: Dedexifiction of balances
- d20764a: fix: unawaited promise
- a25771e: prettier fix
- 5a54fd6: Update init data
- f926b14: Update init data
- 603bc1e: feat: added `Chain.hasExtrinsicSignatureTypePrefix` property
- 89e7b6b: feat: support foreign assets pallet
- 66a31f4: Update init data
- ade2908: feat: added chainType to `Chain` type definition
- c4d5967: bump typescript version
- d58d1a2: Update init data
- 776432e: build: use type import for types only library
- 2c865c4: Update init data
- b024b64: generate init data
- ea4d120: feat: migrated to scale-ts
- 23f0d3a: chore: updated init data
- 620b7eb: Dependency updates
- dc0eaeb: update init data
- 14483ac: update init data
- b6f986f: update init data
- 114d885: fix: typings
- 5aadf99: feat: native token balances on custom networks
- fd7f109: Update init data
- b5a3f7d: Update init data
- 4cace80: add: dcentName property on tokens
- d981017: fix: rename univ2 poolAddress -> contractAddress
- 0f4def6: Change types for EVM network to allow 'SimpleEvmNetwork' type for use in frontend
- afb0284: feat: upgraded @talismn/balances-react to support new chaindata
- 1a8818a: Update init data
- fe275d9: Update init data
- 6d9e378: fix: remap lookup ids when building miniMetadatas
- 05ca588: feat: migrated to pnpm
- 4b830e8: Update for extension manifest v3

## 0.7.0

### Minor Changes

- b920ab98: Added GPL licence

### Patch Changes

- 3c1a8b10: Dependency updates

## 0.6.0

## 0.5.0

### Minor Changes

- 1a2fdc73: feat: add isUnknownFeeToken on Chain

## 0.4.4

### Patch Changes

- f7aca48b: eslint rules
- 48f0222e: fix: removed some explicit `any`s
- 01bf239b: fix: packages publishing with incorrect interdependency versions

## 0.4.3

### Patch Changes

- 79f6ccf6: added latestMetadataQrUrl to chaindata chains
- c24dc1fb: feat: added themeColor property to chains, evmNetworks, tokens

## 0.4.2

## 0.4.1

### Patch Changes

- 8adc7f06: feat: switched build tool to preconstruct

## 0.2.1

### Patch Changes

- 4aa691d: feat: new balance modules

## 0.2.0

## 0.1.10

### Patch Changes

- fix: a variety of improvements from the wallet integration

## 0.1.9

### Patch Changes

- 8ecb8214: fix: get token logo urls from chaindata-provider

## 0.1.8

## 0.1.7

## 0.1.6

### Patch Changes

- ca50757: feat: implemented token fiat rates in @talismn/balances

## 0.1.5

### Patch Changes

- d66c5bc: fix: evm native tokens

## 0.1.4

## 0.1.3

### Patch Changes

- d5f69f7: fix: migrated orml token code into substrate orml module

## 0.1.2

### Patch Changes

- 5af305c: switched build output from esm to commonjs for ecosystem compatibility

## 0.1.1

### Patch Changes

- Fixed publish config

## 0.1.0

### Minor Changes

- 43c1a3a: Initial release
