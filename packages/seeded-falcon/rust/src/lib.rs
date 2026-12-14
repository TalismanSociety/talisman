use fn_dsa_comm::{sign_key_size, CryptoRng, RngCore, RngError};
use fn_dsa_kgen::{KeyPairGenerator, KeyPairGeneratorStandard};
use fn_dsa_sign::{SigningKey, SigningKeyStandard};
use fn_dsa_vrfy::{VerifyingKey, VerifyingKeyStandard, DOMAIN_NONE, HASH_ID_ORIGINAL_FALCON};
use sha3::{
    digest::{ExtendableOutput, Update, XofReader},
    Shake256,
};
use zeroize::{Zeroize, Zeroizing};

const VERSION: u8 = 2;
const SEED_LEN: usize = 32;
const DIGEST_LEN: usize = 64;
const RANDOMNESS_LEN: usize = 32;
const KEYGEN_DOMAIN: &[u8] = b"bittensor/falcon/v1/keygen";
const SIGNING_DOMAIN: &[u8] = b"bittensor/falcon/v1/signing";

const OK: i32 = 0;
const UNSUPPORTED_PROFILE: i32 = 1;
const INVALID_PRIVATE_KEY: i32 = 2;
const SELF_CHECK_FAILED: i32 = 3;

struct Degree {
    logn: u32,
    public_key_len: usize,
    signature_len: usize,
    public_key_header: u8,
}

const FALCON_512: Degree = Degree {
    logn: 9,
    public_key_len: 897,
    signature_len: 666,
    public_key_header: 9,
};
const FALCON_1024: Degree = Degree {
    logn: 10,
    public_key_len: 1793,
    signature_len: 1280,
    public_key_header: 10,
};

fn degree(profile: u8) -> Option<&'static Degree> {
    match profile {
        6 | 7 => Some(&FALCON_512),
        8 | 9 => Some(&FALCON_1024),
        _ => None,
    }
}

struct Stream(sha3::Shake256Reader);

impl Stream {
    fn new(domain: &[u8], profile: u8, seed: &[u8], binding: &[u8]) -> Self {
        let mut hash = Shake256::default();
        hash.update(domain);
        hash.update(&[VERSION, profile]);
        hash.update(seed);
        hash.update(binding);
        Self(hash.finalize_xof())
    }
}

impl CryptoRng for Stream {}

impl RngCore for Stream {
    fn next_u32(&mut self) -> u32 {
        let mut bytes = [0; 4];
        self.fill_bytes(&mut bytes);
        u32::from_le_bytes(bytes)
    }
    fn next_u64(&mut self) -> u64 {
        let mut bytes = [0; 8];
        self.fill_bytes(&mut bytes);
        u64::from_le_bytes(bytes)
    }
    fn fill_bytes(&mut self, dest: &mut [u8]) {
        self.0.read(dest);
    }
    fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), RngError> {
        self.fill_bytes(dest);
        Ok(())
    }
}

fn keypair(profile: u8, degree: &Degree, seed: &[u8]) -> (Vec<u8>, Zeroizing<Vec<u8>>) {
    let mut public = vec![0; degree.public_key_len];
    let mut private = Zeroizing::new(vec![0; sign_key_size(degree.logn)]);
    let mut rng = Stream::new(KEYGEN_DOMAIN, profile, seed, &[]);
    KeyPairGeneratorStandard::default().keygen(degree.logn, &mut rng, &mut private, &mut public);
    (public, private)
}

fn verify(degree: &Degree, public: &[u8], digest: &[u8], signature: &[u8]) -> bool {
    public.first() == Some(&degree.public_key_header)
        && VerifyingKeyStandard::decode(public)
            .map(|key| key.verify(signature, &DOMAIN_NONE, &HASH_ID_ORIGINAL_FALCON, digest))
            .unwrap_or(false)
}

unsafe fn input<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    core::slice::from_raw_parts(ptr, len)
}

unsafe fn output(ptr: *mut u8, bytes: &[u8]) {
    core::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
}

#[no_mangle]
pub extern "C" fn falcon_alloc(len: usize) -> *mut u8 {
    let mut buffer = core::mem::ManuallyDrop::new(Vec::<u8>::with_capacity(len));
    buffer.as_mut_ptr()
}

#[no_mangle]
pub unsafe extern "C" fn falcon_free(ptr: *mut u8, len: usize) {
    Vec::from_raw_parts(ptr, len, len).zeroize();
}

#[no_mangle]
pub unsafe extern "C" fn falcon_public_key(profile: u8, seed: *const u8, out: *mut u8) -> i32 {
    let Some(degree) = degree(profile) else {
        return UNSUPPORTED_PROFILE;
    };
    let (public, _) = keypair(profile, degree, input(seed, SEED_LEN));
    output(out, &public);
    OK
}

#[no_mangle]
pub unsafe extern "C" fn falcon_sign_digest(
    profile: u8,
    seed: *const u8,
    digest: *const u8,
    randomness: *const u8,
    out: *mut u8,
) -> i32 {
    let Some(degree) = degree(profile) else {
        return UNSUPPORTED_PROFILE;
    };
    let seed = input(seed, SEED_LEN);
    let digest = input(digest, DIGEST_LEN);
    let (public, private) = keypair(profile, degree, seed);
    let Some(mut key) = SigningKeyStandard::decode(&private) else {
        return INVALID_PRIVATE_KEY;
    };

    let mut binding = Zeroizing::new([0u8; 64]);
    let mut binding_hash = Shake256::default();
    binding_hash.update(seed);
    binding_hash.update(digest);
    binding_hash.update(&public);
    binding_hash.finalize_xof().read(binding.as_mut());

    let mut rng = Stream::new(
        SIGNING_DOMAIN,
        profile,
        input(randomness, RANDOMNESS_LEN),
        binding.as_ref(),
    );
    let mut signature = vec![0; degree.signature_len];
    key.sign(&mut rng, &DOMAIN_NONE, &HASH_ID_ORIGINAL_FALCON, digest, &mut signature);
    if !verify(degree, &public, digest, &signature) {
        return SELF_CHECK_FAILED;
    }
    output(out, &signature);
    OK
}

#[no_mangle]
pub unsafe extern "C" fn falcon_verify_digest(
    profile: u8,
    public: *const u8,
    digest: *const u8,
    signature: *const u8,
) -> i32 {
    let Some(degree) = degree(profile) else {
        return 0;
    };
    verify(
        degree,
        input(public, degree.public_key_len),
        input(digest, DIGEST_LEN),
        input(signature, degree.signature_len),
    ) as i32
}
