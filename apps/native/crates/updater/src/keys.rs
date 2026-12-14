//! The ed25519 key set per channel that native update manifests are checked against,
//! compiled into the app.
//!
//! A set, not one key, so a rotation strands nobody: a build ships trusting the old and the
//! new key, and only then is the secret swapped. Each key has an id (the first 8 hex of the
//! sha256 of its public key) and a manifest names the key that signed it. The private halves
//! are `MODUO_NATIVE_KEY_STAGING` and `MODUO_NATIVE_KEY_PRODUCTION` in the `desktop-signing`
//! environment, made by `bun scripts/release/ota-keygen.ts --product native`, which prints the
//! lines to paste below. Never the Tauri minisign key or the OTA bundle keys.
//!
//! A channel with no key verifies nothing (`Refusal::NoKey`), so no update applies there.
//! `scripts/release/native-manifest.ts` reads the two lists below by their shape: keep one
//! `("<id>", [<32 bytes>]),` tuple per key.

use base64::Engine as _;
use ed25519_dalek::{Signature, VerifyingKey};
use sha2::{Digest, Sha256};

use crate::Channel;

/// A trusted key: its id and its 32-byte ed25519 public key.
pub type TrustedKey = (&'static str, [u8; 32]);

/// Staging's keys. None yet: Mike runs the keygen (ND-3's trap), then pastes its lines here.
const STAGING: &[TrustedKey] = &[(
    "5851ec8b",
    [
        110, 52, 79, 104, 189, 122, 130, 158, 246, 66, 239, 123, 143, 88, 208, 22, 70, 145, 95, 64,
        24, 124, 76, 158, 226, 41, 224, 133, 128, 142, 59, 80,
    ],
)];

/// Production's keys. None yet, as for staging.
const PRODUCTION: &[TrustedKey] = &[(
    "65a0b529",
    [
        25, 137, 176, 40, 214, 119, 211, 156, 4, 108, 1, 46, 161, 15, 238, 208, 165, 124, 16, 167,
        235, 178, 165, 243, 230, 241, 126, 161, 146, 200, 110, 159,
    ],
)];

/// The ND-3 test key (`tests/fixtures/test-key.txt`, id `dbd2a2df`): the only key an `e2e`
/// build trusts, on either channel (ND-10's end-to-end run). Never in a shipped build.
#[cfg(feature = "e2e")]
pub const E2E_TEST_KEY: TrustedKey = (
    "dbd2a2df",
    [
        124, 238, 243, 116, 4, 173, 157, 226, 62, 189, 177, 165, 42, 92, 69, 173, 83, 221, 244,
        117, 103, 184, 8, 170, 117, 95, 235, 228, 232, 12, 149, 133,
    ],
);

/// The keys a channel's manifests may be signed with; empty while it has none.
#[cfg(not(feature = "e2e"))]
pub fn channel_keys(channel: Channel) -> &'static [TrustedKey] {
    match channel {
        Channel::Staging => STAGING,
        Channel::Production => PRODUCTION,
    }
}

/// An `e2e` build trusts only the test key, so a real channel's manifests never verify in it
/// and its test manifests never verify in a shipped build.
#[cfg(feature = "e2e")]
pub fn channel_keys(_channel: Channel) -> &'static [TrustedKey] {
    // Read so the channel keys stay checked by the compiler in this build too.
    let _ = (STAGING, PRODUCTION);
    &[E2E_TEST_KEY]
}

/// A public key's id: the first 8 lowercase hex characters of its sha256.
pub fn key_id(public: &[u8; 32]) -> String {
    Sha256::digest(public)
        .iter()
        .take(4)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// True when `signature` (standard base64 of a 64-byte ed25519 signature, surrounding
/// whitespace allowed) is `key`'s strict signature over `message`. Anything malformed is
/// `false`, never a panic.
pub fn verify(key: &[u8; 32], message: &[u8], signature: &[u8]) -> bool {
    let Ok(sig) = base64::engine::general_purpose::STANDARD.decode(signature.trim_ascii()) else {
        return false;
    };
    let (Ok(sig), Ok(key)) = (Signature::from_slice(&sig), VerifyingKey::from_bytes(key)) else {
        return false;
    };
    key.verify_strict(message, &sig).is_ok()
}
