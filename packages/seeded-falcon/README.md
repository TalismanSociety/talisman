# @talismn/seeded-falcon

Seeded Falcon-512 and Falcon-1024 for Bittensor post-quantum accounts: public key from a 32-byte seed, signature over a 64-byte digest, and verification. It is a WebAssembly build of [fn-dsa](https://github.com/pornin/rust-fn-dsa) with the key-generation and signing streams that Bittensor defines.

What is standard and what is not:

- The algorithm is the original Falcon (NIST round 3, padded signatures), not FN-DSA (FIPS 206). A round-3 Falcon verifier that reads the padded format accepts its public keys and signatures, with the 64-byte digest as the message.
- Keys derived from a seed are not portable. The derivation is defined by the chain and depends on how fn-dsa `0.3.0` consumes its random stream. Another Falcon library, or another fn-dsa version, gives a different key from the same seed, so the version is pinned exactly.
- There is no random key generation, no secret-key import or export, and no message signing. The caller hashes the message into the digest.

It does not build transactions, headers or digests. `@talismn/crypto` does that.

## Why "seeded-falcon"

The name states what the package guarantees: the same Falcon key from the same seed, under a chain's seeded derivation. A plain `falcon` would suggest general Falcon: random key generation, key import, and keys that match other Falcon libraries for the same seed. This package does none of that. The name does not say Bittensor, because other chains use the same construction with their own constants. FN-DSA, if it is ever needed, belongs in a separate package, because it changes the key generation, the encodings and the signed message.

## Protocol

The module follows `subtensor_hashed::falcon` in [subtensor](https://github.com/RaoFoundation/subtensor) at commit `3efc1d78c`:

| Profile | Account | Public key | Signature |
| --- | --- | --- | --- |
| 6 | Falcon-512, rotating | 897 bytes | 666 bytes |
| 7 | Falcon-512, fixed | 897 bytes | 666 bytes |
| 8 | Falcon-1024, rotating | 1793 bytes | 1280 bytes |
| 9 | Falcon-1024, fixed | 1793 bytes | 1280 bytes |

- Backend: fn-dsa `=0.3.0`, `no_avx2`. This is the original Falcon padded format, not the final FN-DSA standard.
- Key generation: `KeyPairGeneratorStandard` fed by `SHAKE256("bittensor/falcon/v1/keygen" ‖ 2 ‖ profile ‖ seed)`.
- Signing: `DOMAIN_NONE` and `HASH_ID_ORIGINAL_FALCON`, fed by `SHAKE256("bittensor/falcon/v1/signing" ‖ 2 ‖ profile ‖ randomness ‖ SHAKE256-512(seed ‖ digest ‖ public key))`. The module verifies each signature before it returns it.

Pass 32 fresh random bytes as `randomness` for each signature.

## Usage

```ts
import { getFalconPublicKey, signFalconDigest, verifyFalconDigest } from "@talismn/seeded-falcon"

const publicKey = getFalconPublicKey(7, seed)
const signature = signFalconDigest(7, seed, digest, crypto.getRandomValues(new Uint8Array(32)))
verifyFalconDigest(7, publicKey, digest, signature) // true
```

The calls are synchronous. The first call compiles and instantiates the module, about 190 KB, with `new WebAssembly.Module`. An environment without WebAssembly gets an error on the first call; React Native resolves the `react-native` entry instead (see below). A browser extension page needs `'wasm-unsafe-eval'` in its content security policy.

## Entries and native builds

The package has two entries, chosen by export condition. Both share the API, the profiles and the input checks:

- The default entry runs the WebAssembly module.
- The `react-native` entry never loads the module. It takes its backend from the app: `setFalconBackend(backend)` installs a native build of the crate. Until then `isFalconAvailable()` returns `false` and the other calls throw. A UI uses `isFalconAvailable()` to hide Falcon options.

The three calls that need Rust go through one synchronous backend, `FalconBackend`: `publicKey`, `signDigest` and `verifyDigest`, on raw bytes. The C exports of `rust/src/lib.rs` (`falcon_public_key`, `falcon_sign_digest`, `falcon_verify_digest`, `falcon_alloc`, `falcon_free`) are the contract for every build. To add native signing, compile the same crate for iOS and Android, call those exports from a native module, wrap them in a `FalconBackend`, and pass it to `setFalconBackend` at startup, before anything derives or signs with a Falcon key. Callers such as `@talismn/crypto` need no change.

## Build the module

`src/wasm.gen.ts` holds the module, base64-encoded. To regenerate it from `rust/`, install Rust with rustup, then run:

```sh
pnpm --filter @talismn/seeded-falcon build:wasm
```

`rust/rust-toolchain.toml` pins the compiler, and `rust/Cargo.lock` pins the crates, so the output is byte-identical to the committed module. The script prints its sha256, which also appears at the top of `src/wasm.gen.ts`.

## Licence

This package is under the Talisman Licence (see `LICENSE`). The module includes fn-dsa, which is under the Unlicense, and the RustCrypto `sha3` and `zeroize` crates, under MIT or Apache-2.0.
