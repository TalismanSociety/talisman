use parity_scale_codec::Encode;
use std::fmt::Write as _;
use subtensor_hashed::falcon::{
    self, ALGORITHM_512, ALGORITHM_1024, Descriptor, FIXED_ALGORITHM_512, FIXED_ALGORITHM_1024,
    Header, SignerAddress, VERSION,
};

const PROFILES: [u8; 4] = [FIXED_ALGORITHM_512, ALGORITHM_512, FIXED_ALGORITHM_1024, ALGORITHM_1024];
const RANDOMNESS: [u8; 32] = [0x09; 32];

fn public_key(profile: u8, seed: &[u8; 32]) -> Vec<u8> {
    falcon::public_key_from_seed(profile, seed).expect("public key from seed")
}

fn commitment(profile: u8, seed: &[u8; 32]) -> [u8; 64] {
    falcon::commitment(profile, &public_key(profile, seed)).expect("commitment")
}

fn account_for(profile: u8, initial_commitment: [u8; 64]) -> [u8; 32] {
    falcon::account_id(&Descriptor {
        version: VERSION,
        algorithm: profile,
        initial_commitment,
    })
}

fn fixed_header(profile: u8) -> ([u8; 32], Header) {
    (1..=u8::MAX)
        .map(|i| {
            let seed = [i; 32];
            let current = commitment(profile, &seed);
            let header = Header {
                account: account_for(profile, current),
                version: VERSION,
                algorithm: profile,
                generation: 0,
                public_key: public_key(profile, &seed),
                next_commitment: current,
            };
            (seed, header)
        })
        .find(|(_, header)| header.is_valid_stateless())
        .expect("a seed byte whose fixed header is valid")
}

fn rotating_header(profile: u8) -> ([u8; 32], Header) {
    let seed = [0x11; 32];
    let header = Header {
        account: account_for(profile, commitment(profile, &[0x01; 32])),
        version: VERSION,
        algorithm: profile,
        generation: 5,
        public_key: public_key(profile, &seed),
        next_commitment: commitment(profile, &[0x22; 32]),
    };
    (seed, header)
}

fn tampered(payload: &[u8]) -> Vec<u8> {
    match payload {
        [] => vec![0x00],
        [first, rest @ ..] => [&[first ^ 0x01][..], rest].concat(),
    }
}

fn proof_case(seed: &[u8; 32], header: &Header, payload: &[u8]) -> String {
    let proof = header
        .sign(seed, payload, &RANDOMNESS)
        .expect("Header::sign")
        .encode();
    assert_eq!(Some(proof.len()), falcon::proof_len(header.algorithm), "proof length");
    let decoded = SignerAddress::from_bytes(&proof).expect("SignerAddress::from_bytes");
    assert!(decoded.verify(payload), "proof verifies");
    assert!(!decoded.verify(&tampered(payload)), "proof rejects a tampered payload");

    let mut json = String::from("  {\n    \"kind\": \"proof\",\n");
    for (name, value) in [
        ("profile", hex::encode([header.algorithm])),
        ("generation", hex::encode(header.generation.encode())),
        ("seed", hex::encode(seed)),
        ("header", hex::encode(header.encode())),
        ("payload", hex::encode(payload)),
        ("randomness", hex::encode(RANDOMNESS)),
        ("proof", hex::encode(&proof)),
        ("publicKey", hex::encode(&header.public_key)),
    ] {
        writeln!(json, "    \"{name}\": \"{value}\",").unwrap();
    }
    json.truncate(json.len() - 2);
    json.push_str("\n  }");
    json
}

fn public_key_case(profile: u8) -> String {
    let seed = [0x07; 32];
    format!(
        "  {{\n    \"kind\": \"publicKeyFromSeed\",\n    \"profile\": \"{}\",\n    \"seed\": \"{}\",\n    \"publicKey\": \"{}\"\n  }}",
        hex::encode([profile]),
        hex::encode(seed),
        hex::encode(public_key(profile, &seed)),
    )
}

fn main() {
    let payload_a: Vec<u8> = (0..300).map(|k| (k % 256) as u8).collect();
    let mut cases = Vec::new();
    for profile in PROFILES {
        let (seed, header) = if falcon::is_fixed_profile(profile) {
            fixed_header(profile)
        } else {
            rotating_header(profile)
        };
        for payload in [&payload_a[..], &[][..]] {
            cases.push(proof_case(&seed, &header, payload));
        }
    }
    cases.extend(PROFILES.map(public_key_case));
    print!("[\n{}\n]\n", cases.join(",\n"));
}
