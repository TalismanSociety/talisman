# @talismn/util

## 2.3.2

### Patch Changes

- e56e834: bump dependencies

## 2.3.1

### Patch Changes

- fc8773d: `formatDecimals` formats a value below its smallest digit at the precision it was asked for: `formatDecimals("0.0000001", 6)` is `"< 0.000001"`, not `"< < 0.0001"`, and the smallest value is formatted with the call's digits, options and locale. A negative value reads as its positive value with a minus sign: a value closer to zero than the last digit reads `"> -0.0001"` instead of `"-0"`, and the sign no longer counts as a digit (`-0.5966` was `"-0.6"`, `-1.23456` was `"-1.23"`, `-1234.56` was `"-1,240"`). A negative zero reads `"0"`.

## 2.3.0

### Minor Changes

- 83b34df: ChainConnectorDot no longer fails requests or moves to another endpoint when the app resumes from the background: its timeouts count only the time the JS runtime ran (`setAwakeTimeout`), and sockets that sat through a long suspension reconnect to the same endpoint. A host whose runtime keeps running while it is cut off (a webview whose app is in the background) marks that time with `setSuspended()`, and from its first call only a gap of 15s or more between timer runs is taken for a suspension it didn't mark, so a busy JS thread doesn't restart the timeouts. In a hidden page, timer throttling is held as one suspension until the page is shown or its timers run on time again, so timeouts don't restart every time a throttled timer runs.

### Patch Changes

- 83b34df: Suspension timers work in a service worker whose `document` is a shim, and a timeout cancelled from a resume listener no longer fires. ChainConnectorDot no longer replaces the socket of an extrinsic in flight or watched after a long suspension, leaves a rate-limiting endpoint when a resume comes during the switch, and keeps the endpoint once more after a resume whose first event is a socket error. dTAO polls read the best block once per poll, so an unreachable chain is reported after one request timeout

## 2.2.0

### Minor Changes

- bd18aa5: Add `formatCompactPrice`, which splits a compact price into parts so a long run of leading fraction zeros can be shown as a count, and `formatCurrencyToParts`, the parts form of `formatCurrency`
- 97bf27f: add `getCurrencyFractionDigits`, the decimals of a currency's smallest unit, show bitcoin, ether and tao to 6, 5 and 4 decimals in `formatCurrency`, and the rupiah to 0 in every browser

### Patch Changes

- 74350e8: bump dependencies
- 4ab1154: add `formatCurrency`: ₿, Ξ and τ symbols for BTC, ETH and TAO, `$` for USD in every locale, and the code after the value in code display. `formatPrice` uses it

## 2.1.1

### Patch Changes

- 407bf8c: Speed up u8aToHex with a byte-to-hex lookup table
- 407bf8c: Remove redundant tests and speed up slow ones
- c45cff8: yieldToEventLoop yields at background priority through scheduler.postTask where it exists, so pending messages and IPC replies run first

## 2.1.0

### Minor Changes

- bf998fe: add getErrorMessage to read the message of any thrown value; getLoadable errors from values without a message now read "Unknown error"

### Patch Changes

- 9ff568c: deprecate isBooleanTrue in favor of isTruthy
- a9ebed5: add package descriptions and update READMEs
- 5c2938e: remove placeholder tests and commented-out code

## 2.0.1

### Patch Changes

- ba2381a: Bump dev tooling dependencies
- 65d5779: Bump bignumber.js, dexie, zod, react-icons, color and p-queue

## 2.0.0

### Major Changes

- f0abc19: Relicense: packages move from GPL-3.0-or-later to the Talisman Licence, except `@talismn/orb`, which moves to MIT.

### Minor Changes

- 4f1ba49: JS-thread stall attribution hooks:

  - `@talismn/util`: new `reportJsActivity(label, durMs?)` — reports to an optional host-installed `globalThis.__recordJsActivity` hook (no-op otherwise), so host apps running a JS-thread stall watchdog can attribute blocked time to library work. `createTimeSlicer`/`switchMapChunked`/`concatMapChunked` accept a `label` and report slices that ran ≥3× past their budget (a single indivisible work item blocked the thread).
  - `@talismn/balances`: labeled the chunked decode/aggregation pipelines, and reports full-metadata parses (`parseMetadataRpcCached` cache misses, with duration and cache pressure) and miniMetadata builds.

- 187a064: Migrate the substrate stack from @polkadot/\* to the polkadot-api ecosystem

  - `@talismn/chain-connectors`: `ChainConnectorDot` rebuilt on `@polkadot-api/ws-provider` + `substrate-client` (native endpoint failover, auto-resubscribe on reconnect, keep-alive, `StaleRpcError`); `asProvider()` removed; `@talismn/connection-meta` retired
  - `@talismn/sapi`: fee estimation and `CheckMetadataHash` payloads built with `@polkadot-api/tx-utils`/`signers-common`; pjs `TypeRegistry` helpers removed; `SignerPayloadJSON` type vendored
  - `@talismn/balances`: substrate-psp22 module ported off `@polkadot/api-contract` (hand-rolled selectors + scale codecs, byte-parity tested)
  - `@talismn/crypto`: adds `signSubstrate` (sr25519/ed25519/ecdsa/ethereum, pjs byte-parity), pjs keystore JSON encrypt/decrypt (scrypt + xsalsa20poly1305), sr25519 shared-secret helpers
  - `@talismn/util`: adds pjs-parity byte/hex helpers (`hexToU8a`, `u8aToHex`, `u8aWrapBytes`, …) and `assert`

### Patch Changes

- 253ca85: bound in-memory caches: getSharedObservable entries are dropped when unused, sol-spl dynamic token metadata cache is LRU-bounded
- 4f1ba49: feat: balances chunking
- 24fee4e: Upgrade to typescript 7, switch build tool from tsup to tsdown

## 1.1.0

### Minor Changes

- c6ffb9c: add `stripHexPrefix` helper
- 0a94c4b: bump dependencies
- bbf4fca: bump dependencies

### Patch Changes

- 91cdabe: bump bignumber.js to 11.1.3
- aa5e55b: fix unsafe instanceOf usage
- 9aa9c72: build with typescript 6 (dev tooling). crypto/keyring type-compat fixes are byte-identical with no behaviour change

## 1.0.1

### Patch Changes

- c83c063: fix: explicit vitest imports

## 1.0.0

### Major Changes

- 19fd19d: remove classNames/cn utilities

### Patch Changes

- 51e0da6: bump tailwind-merge

## 0.5.8

### Patch Changes

- e70d6e6: fix: negative values in formatDecimals
- e70d6e6: fix: github url

## 0.5.7

### Patch Changes

- 8faa23a: utilities for earn tab
- dd51038: apply biome lint suggestions
- bd74d55: github url in package.json
- 1977d5d: fix typescript config for tests
- 250839f: migration from preconstruct to tsup
- 250839f: migrate eslint+prettier to biome

## 0.5.6

### Patch Changes

- 05e1e30: fix: dont throw from formatDecimals when maximumSignificantDigits is too big

## 0.5.5

### Patch Changes

- 1cb2c51: feat: comments for getQuery$

## 0.5.4

### Patch Changes

- 72acc04: chore: tidied up tsconfig.json

## 0.5.3

### Patch Changes

- f2d3cf5: getQuery$
- f2d3cf5: pin @types/lodash-es version

## 0.5.2

### Patch Changes

- e399b86: chore: bump min nodejs version to 20

## 0.5.1

### Patch Changes

- dfe2992: getLoadable$
- a922bed: feat: swappable chaindata storage
- f0a103b: feat: updates for solana

## 0.5.0

### Minor Changes

- a5a3595: shared utilities

### Patch Changes

- d2071a1: feat: isAbortError

## 0.4.2

### Patch Changes

- 78f3616: bump pjs and papi deps

## 0.4.1

### Patch Changes

- 68f807a: improved formatPrice

## 0.4.0

### Minor Changes

- f33ab10: feat: format price signature

## 0.3.2

### Patch Changes

- e704203: add: isNotNil and isTruthy utilities

## 0.3.1

### Patch Changes

- 9c4a335: chore: updated readme

## 0.3.0

### Minor Changes

- 68bf06a: feat: isBooleanTrue helper
- 1e69fd7: bump deps
- 89e4533: add isAscii method
- 1eacbbc: feat: tapDebug
- d11555c: refactor: core package
- 84dd6ac: formatPrice utility

### Patch Changes

- d58d1a2: fetch miniMetadata only if necessary
- 64e4344: bump deps
- 5b747e8: fix: evm tx timeouts
- e75f799: chore: upgrade polkadot-js dependencies
- a25771e: prettier fix
- 122f828: added formatTokenDecimals util fn
- 372f995: replace ethers by viem
- c4d5967: bump typescript version
- e0eb84a: Error handling improvements
- 620b7eb: Dependency updates
- afb0284: feat: upgraded @talismn/balances-react to support new chaindata
- d58d1a2: Update chaindata hydration, and minimetadata fetching, to be less blocking
- 05ca588: feat: migrated to pnpm

## 0.2.0

### Minor Changes

- b920ab98: Added GPL licence
- 7573864f: chore: remove dead code

### Patch Changes

- 2d0ae30b: fix: non-conflict tw class merging for classNames via twMerge

## 0.1.9

### Patch Changes

- f7aca48b: eslint rules
- 01bf239b: feat: crowdloan and nom pool balances
- 48f0222e: fix: removed some explicit `any`s
- 01bf239b: fix: packages publishing with incorrect interdependency versions

## 0.1.8

### Patch Changes

- 3068bd60: feat: stale balances and exponential rpc backoff

## 0.1.7

### Patch Changes

- c651551c: build: move `@polkadot` dependencies to `peerDependencies`

## 0.1.6

### Patch Changes

- 8adc7f06: feat: switched build tool to preconstruct

## 0.1.5

### Patch Changes

- 4aa691d: feat: new balance modules
- a63dbb3: feat: formatDecimal allow for BigNumber amount

## 0.1.4

### Patch Changes

- fix: a variety of improvements from the wallet integration

## 0.1.3

### Patch Changes

- 5af305c: switched build output from esm to commonjs for ecosystem compatibility

## 0.1.2

### Patch Changes

- 2ccd51b: feat: implemented @talismn/balances-substrate-native

## 0.1.1

### Patch Changes

- Fixed publish config

## 0.1.0

### Minor Changes

- 43c1a3a: Initial release
