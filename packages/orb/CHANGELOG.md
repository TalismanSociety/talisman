# @talismn/orb

## 2.0.0

### Major Changes

- 7f30ec4: Draw a Bittensor logo on request, and drop the dependency on `@talismn/crypto` so the package only depends on MIT-licensed code. `TalismanOrbData.platform` is replaced by `logo`, and seeds that are not an Ethereum, Substrate or Solana address no longer get a Polkadot logo.

### Patch Changes

- e56e834: bump dependencies
- 7f30ec4: Tests resolve `@talismn/seeded-falcon` from source

## 1.0.5

### Patch Changes

- Updated dependencies [942e929]
- Updated dependencies [942e929]
- Updated dependencies [942e929]
- Updated dependencies [59f54af]
- Updated dependencies [aa26961]
- Updated dependencies [aa26961]
  - @talismn/crypto@1.3.0

## 1.0.4

### Patch Changes

- 407bf8c: Remove redundant tests and speed up slow ones
- Updated dependencies [6b69acf]
- Updated dependencies [407bf8c]
  - @talismn/crypto@1.2.0

## 1.0.3

### Patch Changes

- a9ebed5: add package descriptions and update READMEs
- Updated dependencies [a9ebed5]
- Updated dependencies [f029165]
  - @talismn/crypto@1.1.1

## 1.0.2

### Patch Changes

- 65d5779: Bump bignumber.js, dexie, zod, react-icons, color and p-queue
- Updated dependencies [67dab7c]
- Updated dependencies [54d4e62]
  - @talismn/crypto@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [1997638]
  - @talismn/crypto@1.0.1

## 1.0.0

### Major Changes

- f0abc19: Relicense: packages move from GPL-3.0-or-later to the Talisman Licence, except `@talismn/orb`, which moves to MIT.

### Patch Changes

- b697337: New Polkadot logo on account orbs, included in data-url variant as well
- 4fba599: substrate overlay
- 24fee4e: Upgrade to typescript 7, switch build tool from tsup to tsdown
- Updated dependencies [921aee5]
- Updated dependencies [187a064]
- Updated dependencies [f0abc19]
- Updated dependencies [24fee4e]
  - @talismn/crypto@1.0.0

## 0.4.3

### Patch Changes

- 9aa9c72: build with typescript 6 (dev tooling). crypto/keyring type-compat fixes are byte-identical with no behaviour change
- Updated dependencies [73ee8d7]
- Updated dependencies [ab11fa6]
- Updated dependencies [9aa9c72]
  - @talismn/crypto@0.3.5

## 0.4.2

### Patch Changes

- Updated dependencies [c83c063]
  - @talismn/crypto@0.3.4

## 0.4.1

### Patch Changes

- e1a736f: simplify getTalsimanOrbDataUrl
- Updated dependencies [177feec]
- Updated dependencies [e1a736f]
  - @talismn/crypto@0.3.3

## 0.4.0

### Minor Changes

- e70d6e6: remove polkadot logo from polkaodt account orbs

### Patch Changes

- e70d6e6: fix: github url
- Updated dependencies [e70d6e6]
  - @talismn/crypto@0.3.2

## 0.3.6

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

## 0.3.5

### Patch Changes

- Updated dependencies [b3b5ff5]
- Updated dependencies [b3b5ff5]
  - @talismn/crypto@0.3.0

## 0.3.4

### Patch Changes

- 72acc04: chore: tidied up tsconfig.json
- Updated dependencies [72acc04]
  - @talismn/crypto@0.2.3

## 0.3.3

### Patch Changes

- Updated dependencies [e399b86]
  - @talismn/crypto@0.2.2

## 0.3.2

### Patch Changes

- f0a103b: feat: updates for solana
- Updated dependencies [a922bed]
- Updated dependencies [f0a103b]
  - @talismn/crypto@0.2.1

## 0.3.1

### Patch Changes

- 78f3616: bump pjs and papi deps

## 0.3.0

### Minor Changes

- 59a150b: Show polkadot icon logo on polkadot account orbs
- a8f7c1e: remove @polkadot/util-crypto dependency

### Patch Changes

- 96cd696: class on orb type svg
- 64e4344: bump deps
- a25771e: prettier fix
- c4d5967: bump typescript version
- 620b7eb: Dependency updates
- f78c909: Remove dependency on `nanoid`
- f44f560: feat: azns lookups
- 05ca588: feat: migrated to pnpm

## 0.2.0

### Minor Changes

- b920ab98: Added GPL licence

## 0.1.0

### Minor Changes

- 308da9f7: init
