//! ND-10's test-only `e2e` feature: a build without it (every shipped build) trusts only the
//! channel keys and never stages an ad hoc signed update; a build with it trusts only the ND-3
//! test key. `cargo test` checks the first, the end-to-end workflow's
//! `cargo test -p moduo-updater --features e2e --test e2e_feature` the second (the other suites
//! assume a shipped build).

use moduo_updater::{keys, Channel, AD_HOC_UPDATES};

/// The ND-3 test key's id (tests/fixtures/vectors.json `keyId`).
const TEST_KEY_ID: &str = "dbd2a2df";

fn vectors_key() -> (String, Vec<u8>) {
    let text = include_str!("fixtures/vectors.json");
    let json: serde_json::Value = serde_json::from_str(text).expect("vectors.json");
    let id = json["keyId"].as_str().expect("keyId").to_owned();
    let key = json["publicKey"]
        .as_array()
        .expect("publicKey")
        .iter()
        .map(|b| u8::try_from(b.as_u64().expect("a byte")).expect("a byte"))
        .collect();
    (id, key)
}

#[cfg(not(feature = "e2e"))]
#[test]
fn a_shipped_build_never_trusts_the_test_key_or_ad_hoc_updates() {
    let (id, key) = vectors_key();
    assert_eq!(id, TEST_KEY_ID);
    for channel in [Channel::Staging, Channel::Production] {
        for (kid, public) in keys::channel_keys(channel) {
            assert_ne!(*kid, TEST_KEY_ID, "{channel:?} trusts the test key");
            assert_ne!(
                public.as_slice(),
                key.as_slice(),
                "{channel:?} trusts the test key"
            );
        }
    }
    // black_box: the value is a constant, which is the point of checking it.
    assert!(!std::hint::black_box(AD_HOC_UPDATES));
}

#[cfg(feature = "e2e")]
#[test]
fn an_e2e_build_trusts_only_the_test_key() {
    let (id, key) = vectors_key();
    assert_eq!(id, TEST_KEY_ID);
    for channel in [Channel::Staging, Channel::Production] {
        let trusted = keys::channel_keys(channel);
        assert_eq!(trusted.len(), 1);
        let (kid, public) = trusted[0];
        assert_eq!(kid, id);
        assert_eq!(public.as_slice(), key.as_slice());
        assert_eq!(keys::key_id(&public), kid);
    }
    assert!(std::hint::black_box(AD_HOC_UPDATES));
}
