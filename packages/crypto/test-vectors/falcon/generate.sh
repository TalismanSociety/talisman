#!/bin/sh
set -eu
SUBTENSOR_COMMIT=3efc1d78cd9f64f8e27a40cada82669295782f5f
cd "$(dirname "$0")"
rm -rf upstream && mkdir upstream
git -C "$1" archive "$SUBTENSOR_COMMIT" primitives/hashed vendor/fips204 | tar -x -C upstream
cp subtensor-hashed.Cargo.toml upstream/primitives/hashed/Cargo.toml
cargo run --release --locked --quiet --manifest-path harness/Cargo.toml > ../../src/bittensorPq/__fixtures__/falcon-proof-vectors.json
