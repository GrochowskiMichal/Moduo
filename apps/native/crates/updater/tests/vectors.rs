//! ND-3, AC4: the TypeScript signer (`scripts/release/native-manifest.ts`) and this verifier
//! agree byte for byte. `fixtures/vectors.json` is what `native-manifest.ts vectors --write`
//! signed with the throwaway test key in `fixtures/test-key.txt` (never a channel key).

use std::collections::BTreeSet;

use moduo_updater::keys::{self, TrustedKey};
use moduo_updater::{verify_offer, Channel, Context, Manifest, Offer};
use serde::Deserialize;

const VECTORS: &str = include_str!("fixtures/vectors.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Vectors {
    key_id: String,
    public_key: Vec<u8>,
    origin: String,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    name: String,
    manifest: String,
    signature: String,
    url: String,
    verifies: bool,
}

#[test]
fn the_test_key_is_no_channel_key() {
    let vectors: Vectors = serde_json::from_str(VECTORS).expect("vectors.json parses");
    for channel in [Channel::Staging, Channel::Production] {
        let set = keys::channel_keys(channel);
        assert!(set
            .iter()
            .all(|(_, public)| public.as_slice() != vectors.public_key));
    }
}

#[test]
fn verifies_the_typescript_vectors() {
    let vectors: Vectors = serde_json::from_str(VECTORS).expect("vectors.json parses");
    let public: [u8; 32] = vectors.public_key.as_slice().try_into().expect("32 bytes");
    assert_eq!(keys::key_id(&public), vectors.key_id);
    let set: Vec<TrustedKey> = vec![(Box::leak(vectors.key_id.clone().into_boxed_str()), public)];
    assert!(vectors.cases.iter().any(|c| c.verifies));
    assert!(vectors.cases.iter().any(|c| !c.verifies));

    for case in &vectors.cases {
        let name = &case.name;
        assert_eq!(
            keys::verify(&public, case.manifest.as_bytes(), case.signature.as_bytes()),
            case.verifies,
            "{name}"
        );
        if !case.verifies {
            continue;
        }
        // Rust writes the same canonical bytes TypeScript signed.
        let m = Manifest::parse(case.manifest.as_bytes()).expect(name);
        assert_eq!(m.canonical(), case.manifest, "{name}");
        assert_eq!(m.key_id, vectors.key_id, "{name}");

        // And the whole offer passes, URL included.
        let channel = match m.channel.as_str() {
            "staging" => Channel::Staging,
            _ => Channel::Production,
        };
        let bad = BTreeSet::new();
        let ctx = Context {
            channel,
            keys: &set,
            target: &m.target,
            arch: &m.arch,
            current_build: m.build - 1,
            bad: &bad,
            server_origin: &vectors.origin,
        };
        let offer = Offer {
            build: m.build,
            version: m.version.clone(),
            url: case.url.clone(),
            manifest: case.manifest.clone(),
            signature: case.signature.clone(),
        };
        assert_eq!(verify_offer(&ctx, &offer), Ok(m), "{name}");
    }
}
