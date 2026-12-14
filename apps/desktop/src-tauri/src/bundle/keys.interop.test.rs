//! SF-4 interop: a manifest canonicalised and signed by `scripts/release/ota-manifest.ts`
//! (Node's ed25519 over the exact bytes, standard base64) verifies here and parses as a
//! `Manifest`. The vector was made with a throwaway key from the seed 1..=32.

use super::verify;
use crate::bundle::manifest::Manifest;

const PUBLIC: [u8; 32] = [
    121, 181, 86, 46, 143, 230, 84, 249, 64, 120, 177, 18, 232, 169, 139, 167, 144, 31, 133, 58,
    230, 149, 190, 215, 224, 227, 145, 11, 173, 4, 150, 100,
];
const MANIFEST: &str = r#"{"kind":"moduo-ota-bundle","schema":1,"channel":"staging","build":1764500000,"version":"1.4.0-rc","gitSha":"abc1234","minNativeApi":1,"zipSha256":"8dcc7e601606217f3b754766511182a916b17e9a26a94c9d887104eba92e9bb2","zipSize":4}"#;
const SIGNATURE: &str =
    "wTH9xHjsWJpTnGy0z/lnCBE7VTz7KgAAK9Tt7zEftcixuj14Nn/sWMVIPoqKwr+XjDMxMPU8etrKswqTdVZmDA==";

#[test]
fn a_node_signed_manifest_verifies_and_parses() {
    assert!(verify(&PUBLIC, MANIFEST.as_bytes(), SIGNATURE.as_bytes()));
    let m = Manifest::parse(MANIFEST.as_bytes()).expect("parses");
    assert_eq!((m.build, m.min_native_api, m.zip_size), (1_764_500_000, 1, 4));
    // One byte different no longer verifies.
    assert!(!verify(&PUBLIC, MANIFEST.replace("1.4.0-rc", "1.4.1-rc").as_bytes(), SIGNATURE.as_bytes()));
}

#[test]
fn the_committed_channel_keys_are_distinct_valid_points() {
    use crate::bundle::keys::public_key;
    use crate::bundle::Channel;
    let staging = public_key(Channel::Staging).expect("staging key");
    let production = public_key(Channel::Production).expect("production key");
    assert_ne!(staging, production);
    for key in [staging, production] {
        assert!(ed25519_dalek::VerifyingKey::from_bytes(&key).is_ok());
    }
}
