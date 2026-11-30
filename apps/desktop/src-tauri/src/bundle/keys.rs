//! Per-channel ed25519 public keys for OTA manifests, compiled into the shell.
//!
//! The private halves are `MODUO_OTA_KEY_STAGING` and `MODUO_OTA_KEY_PRODUCTION`
//! in the `desktop-signing` environment (`scripts/release/ota-keygen.ts`, SF-4).
//! Until a channel's key is filled in here, nothing verifies on that channel and
//! the shell only ever serves its built-in UI (fail closed). These are not the
//! Tauri updater's minisign key: that one is shared by both channels, and a
//! native-update signature must never pass as a bundle.

use base64::Engine as _;
use ed25519_dalek::{Signature, VerifyingKey};

use super::Channel;

/// The channel's 32-byte ed25519 public key, or `None` while it has none.
pub fn public_key(channel: Channel) -> Option<[u8; 32]> {
    // No keys yet: SF-4's `scripts/release/ota-keygen.ts` produces them.
    match channel {
        Channel::Staging => None,
        Channel::Production => None,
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
