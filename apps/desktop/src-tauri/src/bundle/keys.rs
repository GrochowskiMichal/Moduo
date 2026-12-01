//! Per-channel ed25519 public keys for OTA manifests, compiled into the shell.
//!
//! The private halves are `MODUO_OTA_KEY_STAGING` and `MODUO_OTA_KEY_PRODUCTION`
//! in the `desktop-signing` environment (`scripts/release/ota-keygen.ts`, SF-4).
//! A channel without a key here verifies nothing, so the shell serves only its
//! built-in UI there (fail closed). These are not the
//! Tauri updater's minisign key: that one is shared by both channels, and a
//! native-update signature must never pass as a bundle.

use base64::Engine as _;
use ed25519_dalek::{Signature, VerifyingKey};

use super::Channel;

/// The channel's 32-byte ed25519 public key, or `None` while it has none.
pub fn public_key(channel: Channel) -> Option<[u8; 32]> {
    // Made with SF-4's `scripts/release/ota-keygen.ts` on 2026-11-30; the private halves are
    // MODUO_OTA_KEY_STAGING and MODUO_OTA_KEY_PRODUCTION in the `desktop-signing` environment.
    match channel {
        Channel::Staging => Some([111, 72, 57, 150, 127, 127, 65, 233, 82, 243, 242, 191, 91, 253, 109, 65, 97, 213, 32, 178, 34, 195, 225, 171, 136, 239, 220, 222, 101, 166, 171, 224]),
        Channel::Production => Some([42, 36, 38, 17, 224, 177, 61, 247, 116, 254, 161, 92, 132, 166, 50, 235, 28, 250, 54, 198, 120, 80, 104, 13, 242, 103, 81, 83, 122, 212, 92, 96]),
    }
}

/// True when `signature` (standard base64 of a 64-byte ed25519 signature,
/// surrounding whitespace allowed) is `key`'s strict signature over `message`.
/// Anything malformed is `false`, never a panic.
pub fn verify(key: &[u8; 32], message: &[u8], signature: &[u8]) -> bool {
    let Ok(sig) = base64::engine::general_purpose::STANDARD.decode(signature.trim_ascii()) else {
        return false;
    };
    let (Ok(sig), Ok(key)) = (Signature::from_slice(&sig), VerifyingKey::from_bytes(key)) else {
        return false;
    };
    key.verify_strict(message, &sig).is_ok()
}

#[cfg(test)]
#[path = "keys.test.rs"]
mod tests;

#[cfg(test)]
#[path = "keys.interop.test.rs"]
mod interop;
