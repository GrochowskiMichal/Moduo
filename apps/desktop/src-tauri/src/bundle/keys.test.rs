use base64::Engine as _;
use ed25519_dalek::{Signer, SigningKey};

use super::verify;

fn throwaway(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

fn sign_b64(key: &SigningKey, message: &[u8]) -> Vec<u8> {
    base64::engine::general_purpose::STANDARD
        .encode(key.sign(message).to_bytes())
        .into_bytes()
}

#[test]
fn verifies_with_the_channel_key_only() {
    let staging = throwaway(7);
    let production = throwaway(9);
    let manifest = br#"{"kind":"moduo-ota-bundle","channel":"staging"}"#;
    let sig = sign_b64(&staging, manifest);

    assert!(verify(&staging.verifying_key().to_bytes(), manifest, &sig));
    // The other channel's key never verifies it.
    assert!(!verify(&production.verifying_key().to_bytes(), manifest, &sig));
}

#[test]
fn a_changed_manifest_fails() {
    let key = throwaway(7);
    let sig = sign_b64(&key, b"build 1");
    assert!(!verify(&key.verifying_key().to_bytes(), b"build 2", &sig));
}

#[test]
fn tolerates_a_trailing_newline_and_refuses_garbage() {
    let key = throwaway(7);
    let public = key.verifying_key().to_bytes();
    let mut sig = sign_b64(&key, b"m");
    sig.push(b'\n');
    assert!(verify(&public, b"m", &sig));

    assert!(!verify(&public, b"m", b""));
    assert!(!verify(&public, b"m", b"not base64 !!"));
    // Valid base64 of the wrong length.
    assert!(!verify(&public, b"m", b"AAAA"));
    // Not a valid curve point as a key.
    assert!(!verify(&[0xff; 32], b"m", &sig));
}
