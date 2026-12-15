# @talismn/keyring

## 2.2.0

### Minor Changes

- 7f30ec4: Bittensor Falcon-512 and Falcon-1024 accounts: the keyring stores the descriptor of rotating ones, and fee estimates size the proof by profile. New helpers for every scheme: `isAccountBittensorPq`, `isAccountBittensorPqRotating`, `getAccountBittensorPqProfile`, `createBittensorPqTx`, and the `getBittensorPqProfile` connector option
- 7f30ec4: Bittensor quantum-resistant accounts with a fixed ML-DSA-65 key: derivation from a 24-word phrase, transaction proofs, extrinsic framing and fee estimates
- 7f30ec4: Rotating Bittensor quantum-resistant accounts: `pqDescriptor` on the account

### Patch Changes

- 3239c34: Tests resolve workspace dependencies through their source exports.
- Updated dependencies [7f30ec4]
- Updated dependencies [7f30ec4]
- Updated dependencies [7f30ec4]
- Updated dependencies [7f30ec4]
- Updated dependencies [c3e35be]
- Updated dependencies [e56e834]
- Updated dependencies [3239c34]
  - @talismn/crypto@1.4.0

## 2.1.0

### Minor Changes

- ed7481c: `Keyring.export` verifies the current password against `passwordCheck` before it re-encrypts anything, so it rejects a wrong password on a keyring without mnemonics or keypair accounts too

### Patch Changes

- 59f54af: document that `removeMnemonic` keeps the accounts derived from the mnemonic, and that adding the same mnemonic again links them to it
- 942e929: an account stored with a derivation path that `@talismn/crypto` now rejects still loads, decrypts, renames and exports; only deriving from that path again throws, which the keyring never does for a stored account
- 59f54af: `updateAccount` and `updateMnemonic` check every option before applying any, and `addAccountKeypair` and `addAccountDerive` check for an existing account again after they await, so concurrent calls on one keyring can't add the same account twice
- aa26961: the keyring zeroes the decrypted entropy, seeds and derived secret keys it holds once it is done with them, including when a method throws. `getAccountSecretKey` still returns the key to the caller, who owns it
- Updated dependencies [942e929]
- Updated dependencies [942e929]
- Updated dependencies [942e929]
- Updated dependencies [59f54af]
- Updated dependencies [aa26961]
- Updated dependencies [aa26961]
  - @talismn/crypto@1.3.0

## 2.0.4

### Patch Changes

- 407bf8c: Remove redundant tests and speed up slow ones
- Updated dependencies [6b69acf]
- Updated dependencies [407bf8c]
  - @talismn/crypto@1.2.0

## 2.0.3

### Patch Changes

- 4dc5a3c: correct browser minimums in the README
- a9ebed5: add package descriptions and update READMEs
- Updated dependencies [a9ebed5]
- Updated dependencies [f029165]
  - @talismn/crypto@1.1.1

## 2.0.2

### Patch Changes

- Updated dependencies [67dab7c]
- Updated dependencies [54d4e62]
  - @talismn/crypto@1.1.0

## 2.0.1

### Patch Changes

- Updated dependencies [1997638]
  - @talismn/crypto@1.0.1

## 2.0.0

### Major Changes

- f0abc19: Relicense: packages move from GPL-3.0-or-later to the Talisman Licence, except `@talismn/orb`, which moves to MIT.

### Patch Changes

- 24fee4e: Upgrade to typescript 7, switch build tool from tsup to tsdown
- Updated dependencies [921aee5]
- Updated dependencies [187a064]
- Updated dependencies [f0abc19]
- Updated dependencies [24fee4e]
  - @talismn/crypto@1.0.0

## 1.0.12

### Patch Changes

- 9aa9c72: build with typescript 6 (dev tooling). crypto/keyring type-compat fixes are byte-identical with no behaviour change
- Updated dependencies [73ee8d7]
- Updated dependencies [ab11fa6]
- Updated dependencies [9aa9c72]
  - @talismn/crypto@0.3.5

## 1.0.11

### Patch Changes

- a72f647: feat: added Keyring methods for mobile app compatibility

## 1.0.10

### Patch Changes

- c83c063: fix: explicit vitest imports
- Updated dependencies [c83c063]
  - @talismn/crypto@0.3.4

## 1.0.9

### Patch Changes

- e1a736f: cleanup dead code and exports
- Updated dependencies [177feec]
- Updated dependencies [e1a736f]
  - @talismn/crypto@0.3.3

## 1.0.8

### Patch Changes

- e70d6e6: fix: github url
- Updated dependencies [e70d6e6]
  - @talismn/crypto@0.3.2

## 1.0.7

### Patch Changes

- dd51038: apply biome lint suggestions
- bd74d55: github url in package.json
- 1977d5d: fix typescript config for tests
- 250839f: migration from preconstruct to tsup
- 250839f: migrate eslint+prettier to biome
- Updated dependencies [dd51038]
- Updated dependencies [bd74d55]
- Updated dependencies [1977d5d]
- Updated dependencies [250839f]
- Updated dependencies [250839f]
  - @talismn/crypto@0.3.1

## 1.0.6

### Patch Changes

- Updated dependencies [b3b5ff5]
- Updated dependencies [b3b5ff5]
  - @talismn/crypto@0.3.0

## 1.0.5

### Patch Changes

- 72acc04: chore: tidied up tsconfig.json
- Updated dependencies [72acc04]
  - @talismn/crypto@0.2.3

## 1.0.4

### Patch Changes

- e399b86: chore: bump min nodejs version to 20
- Updated dependencies [e399b86]
  - @talismn/crypto@0.2.2

## 1.0.3

### Patch Changes

- a922bed: feat: swappable chaindata storage
- f0a103b: feat: updates for solana
- Updated dependencies [a922bed]
- Updated dependencies [f0a103b]
  - @talismn/crypto@0.2.1

## 1.0.2

### Patch Changes

- d2071a1: allow removing the genesisHash field on a contact
- Updated dependencies [a5a3595]
  - @talismn/crypto@0.2.0

## 1.0.1

### Patch Changes

- Updated dependencies [78f3616]
  - @talismn/crypto@0.1.5

## 1.0.0

### Major Changes

- 3b10752: refactor utils names

### Minor Changes

- 3b10752: add curve property on ledger-polkadot accounts

### Patch Changes

- Updated dependencies [3b10752]
  - @talismn/crypto@0.1.4

## 0.1.4

### Patch Changes

- a16afbc: fix: use new token-rates api
- Updated dependencies [a16afbc]
  - @talismn/crypto@0.1.3

## 0.1.3

### Patch Changes

- e2c56bd: feat: made `@talismn/keyring` compatible with `react-native-quick-crypto`
- e2c56bd: feat: use `crypto.subtle` instead of `@noble/hashes` for pbkdf2 inside of `entropyToSeed` for increased key derivation performance on mobile
- Updated dependencies [e2c56bd]
  - @talismn/crypto@0.1.2

## 0.1.2

### Patch Changes

- def6400: fix: genesisHash checks

## 0.1.1

### Patch Changes

- Updated dependencies [a618c64]
  - @talismn/crypto@0.1.1

## 0.1.0

### Minor Changes

- 1fc1301: custom keyring init

### Patch Changes

- Updated dependencies [1fc1301]
  - @talismn/crypto@0.1.0
