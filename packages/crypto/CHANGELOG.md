# @talismn/crypto

## 1.4.0

### Minor Changes

- 7f30ec4: Bittensor Falcon-512 and Falcon-1024 accounts, fixed and rotating, next to ML-DSA-65: one registry of post-quantum curves (`BITTENSOR_PQ_CURVES`), and helpers that work for every scheme (`isBittensorPqCurve`, `signBittensorPqTransaction`, `encodeBittensorPqReceivingAddress`…)
- 7f30ec4: Bittensor quantum-resistant accounts with a fixed ML-DSA-65 key: derivation from a 24-word phrase, transaction proofs, extrinsic framing and fee estimates
- 7f30ec4: Rotating ML-DSA-65 accounts and their `tao_` receiving addresses
- 7f30ec4: `decodeReceivingAddress` reads Bittensor `tao_` receiving addresses of hashed and rotating quantum-resistant accounts

### Patch Changes

- c3e35be: bump dependencies
- e56e834: bump dependencies
- 3239c34: Tests resolve workspace dependencies through their source exports.
- Updated dependencies [41a63bf]
- Updated dependencies [7f30ec4]
- Updated dependencies [41a63bf]
  - @talismn/seeded-falcon@0.1.0

## 1.3.0

### Minor Changes

- 942e929: Reject malformed substrate derivation paths instead of deriving the root or another account: characters outside `[A-Za-z0-9_]`, numeric codes such as `0x1000` that earlier versions read differently from polkadot-js, and `///password`, which earlier versions derived as the hard junction `//password` (derivation paths take `//` and `/` junctions only; polkadot-js applies the password to the seed). Derive decimal junctions of 2^32 and above, and junction codes over 32 bytes, as polkadot-js does. Reject Solana path indexes that aren't decimal integers below 2^31.
- 942e929: Add `getLegacyDerivationPath`: for a substrate or Solana derivation path that is now rejected, the path that derives the key earlier versions derived from it (`//hard//password` for `//hard///password`), so an account stored with the rejected path can show the path that restores it

### Patch Changes

- 942e929: `getLegacyDerivationPath` gives the root path for an ecdsa path that earlier versions read as the root
- 59f54af: `parseSecretKey` ignores surrounding whitespace, requires an Ethereum key to be exactly 32 bytes, and rejects a Solana JSON array whose elements are not integers 0..255 instead of coercing them to bytes
- aa26961: the derivation functions zero the intermediate keys, seeds and mnemonic bytes they allocate and don't return, and `deriveSubstrateSecretKey` returns a copy of the seed for an empty path instead of the seed itself
- aa26961: the derivation functions leave a `Buffer` seed or key passed to them intact, and zero the copies of keys they hash or discard, also when they throw

## 1.2.0

### Minor Changes

- 6b69acf: Report the EVM mirror balance of substrate accounts as withdrawable on networks with `hasFrontierMirrorWithdraw`

### Patch Changes

- 407bf8c: Remove redundant tests and speed up slow ones

## 1.1.1

### Patch Changes

- a9ebed5: add package descriptions and update READMEs

## 1.1.0

### Minor Changes

- 67dab7c: Add Frontier EVM H160 to SS58 mirror address helpers

### Patch Changes

- 54d4e62: Bump @noble and @scure packages to 2.4.0

## 1.0.1

### Patch Changes

- 1997638: Re-export base64urlnopad from @scure/base

## 1.0.0

### Major Changes

- f0abc19: Relicense: packages move from GPL-3.0-or-later to the Talisman Licence, except `@talismn/orb`, which moves to MIT.

### Minor Changes

- 921aee5: Add `isOnCurveSolanaAddress` (ed25519 curve check for Solana addresses)
- 187a064: Migrate the substrate stack from @polkadot/\* to the polkadot-api ecosystem

  - `@talismn/chain-connectors`: `ChainConnectorDot` rebuilt on `@polkadot-api/ws-provider` + `substrate-client` (native endpoint failover, auto-resubscribe on reconnect, keep-alive, `StaleRpcError`); `asProvider()` removed; `@talismn/connection-meta` retired
  - `@talismn/sapi`: fee estimation and `CheckMetadataHash` payloads built with `@polkadot-api/tx-utils`/`signers-common`; pjs `TypeRegistry` helpers removed; `SignerPayloadJSON` type vendored
  - `@talismn/balances`: substrate-psp22 module ported off `@polkadot/api-contract` (hand-rolled selectors + scale codecs, byte-parity tested)
  - `@talismn/crypto`: adds `signSubstrate` (sr25519/ed25519/ecdsa/ethereum, pjs byte-parity), pjs keystore JSON encrypt/decrypt (scrypt + xsalsa20poly1305), sr25519 shared-secret helpers
  - `@talismn/util`: adds pjs-parity byte/hex helpers (`hexToU8a`, `u8aToHex`, `u8aWrapBytes`, …) and `assert`

### Patch Changes

- 24fee4e: Upgrade to typescript 7, switch build tool from tsup to tsdown

## 0.3.5

### Patch Changes

- 73ee8d7: bump @noble/ciphers to 2.2.0 and mlkem to 2.7.0
- ab11fa6: bump @noble/curves + @noble/hashes to 2.2 and @scure/base/bip32/bip39 to 2.2; port sr25519 derivation from micro-sr25519 to @scure/sr25519. Derivation outputs verified byte-identical.
- 9aa9c72: build with typescript 6 (dev tooling). crypto/keyring type-compat fixes are byte-identical with no behaviour change

## 0.3.4

### Patch Changes

- c83c063: fix: explicit vitest imports

## 0.3.3

### Patch Changes

- 177feec: bittensor mev shield update
- e1a736f: fix comment

## 0.3.2

### Patch Changes

- e70d6e6: fix: github url

## 0.3.1

### Patch Changes

- dd51038: apply biome lint suggestions
- bd74d55: github url in package.json
- 1977d5d: fix typescript config for tests
- 250839f: migration from preconstruct to tsup
- 250839f: migrate eslint+prettier to biome

## 0.3.0

### Minor Changes

- b3b5ff5: bittensor mev shield
- b3b5ff5: update dependencies

## 0.2.3

### Patch Changes

- 72acc04: chore: tidied up tsconfig.json

## 0.2.2

### Patch Changes

- e399b86: chore: bump min nodejs version to 20

## 0.2.1

### Patch Changes

- a922bed: feat: swappable chaindata storage
- f0a103b: feat: updates for solana

## 0.2.0

### Minor Changes

- a5a3595: shared utilities

## 0.1.5

### Patch Changes

- 78f3616: bump pjs and papi deps

## 0.1.4

### Patch Changes

- 3b10752: fix: isAddressEqual to return false if addresses are invalid

## 0.1.3

### Patch Changes

- a16afbc: fix: use new token-rates api

## 0.1.2

### Patch Changes

- e2c56bd: feat: use `crypto.subtle` instead of `@noble/hashes` for pbkdf2 inside of `entropyToSeed` for increased key derivation performance on mobile

## 0.1.1

### Patch Changes

- a618c64: fix: support for ed25519 accounts imported via polkadot-js

## 0.1.0

### Minor Changes

- 1fc1301: custom keyring init
