# Falcon proof vectors

`src/bittensorPq/__fixtures__/falcon-proof-vectors.json` holds Falcon-512 and Falcon-1024 transaction proofs made by subtensor's own `subtensor_hashed::falcon::Header::sign`. The tests in `src/bittensorPq/falcon.test.ts` check that the wallet builds the same header, digest and proof, byte for byte.

## Regenerate

With a clone of [RaoFoundation/subtensor](https://github.com/RaoFoundation/subtensor) and Rust installed:

```sh
packages/crypto/test-vectors/falcon/generate.sh <path to the subtensor clone>
```

The script extracts `primitives/hashed` and `vendor/fips204` from subtensor commit `3efc1d78c` into `upstream/` (gitignored), then runs the harness in `harness/src/main.rs`. Signing with fixed randomness is deterministic, so the output is byte-identical to the committed file.

The extracted sources are unchanged except `primitives/hashed/Cargo.toml`, which the script replaces with `subtensor-hashed.Cargo.toml`. That copy only resolves the entries that upstream inherits from its workspace: edition 2024, `parity-scale-codec` 3.7.5, `scale-info` 2.11.6, and crates.io `sp-core` 37.0.0 and `sp-io` 41.0.1 instead of the polkadot-sdk fork at the same versions. The crate only calls `sp_core::hashing::blake2_256`, and the harness leaves `sp-io` off.

## Cases

All values are lowercase hex without `0x`.

- `proof`: for each profile (7, 6, 9, 8), payload A (300 bytes, byte k = k mod 256) and payload B (empty), signed with randomness `[0x09; 32]`.
  - Fixed profiles 7 and 9 sign with seed `[i; 32]`, the first i from 1 whose header passes `is_valid_stateless` (3 for profile 7, 2 for profile 9), at generation 0.
  - Rotating profiles 6 and 8 sign with seed `[0x11; 32]` at generation 5, for the account of seed `[0x01; 32]`'s key, committing to seed `[0x22; 32]`'s key as the next one.
  - `header` is `Header::encode()`, `proof` is `SignerAddress::encode()`, and `generation` is the SCALE `u64`.
  - The harness asserts each proof's length, that it verifies, and that it fails for a payload with its first byte flipped (the payload `00` for the empty one).
- `publicKeyFromSeed`: `falcon::public_key_from_seed(profile, [0x07; 32])` for each profile.
