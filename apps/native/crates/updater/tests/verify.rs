//! ND-3, AC4: an offer is accepted only when a key from its channel's key set signed its
//! manifest, and every refusal bites, in order. The keys are made here and injected through
//! `Context`; the channel keys in `keys.rs` are never used to sign anything.

use std::collections::BTreeSet;

use base64::Engine as _;
use ed25519_dalek::{Signer as _, SigningKey};
use moduo_updater::keys::{self, TrustedKey};
use moduo_updater::{
    verify_file, verify_offer, Channel, Context, Manifest, Offer, Refusal, MANIFEST_KIND,
    MANIFEST_SCHEMA, MAX_FILE_BYTES,
};
use sha2::{Digest, Sha256};

const ORIGIN: &str = "https://updates.moduo.app";
const ZIP: &[u8] = b"moduo native zip";

fn signing_key(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

fn trusted(seed: u8) -> TrustedKey {
    let public = signing_key(seed).verifying_key().to_bytes();
    (Box::leak(keys::key_id(&public).into_boxed_str()), public)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A valid staging manifest for darwin/aarch64, build 200, signed (by its key id) with `seed`.
fn manifest(seed: u8) -> Manifest {
    Manifest {
        kind: MANIFEST_KIND.to_owned(),
        schema: MANIFEST_SCHEMA,
        channel: "staging".to_owned(),
        target: "darwin".to_owned(),
        arch: "aarch64".to_owned(),
        build: 200,
        version: "2026.1211.0-rc.7".to_owned(),
        git_sha: "0123abcd".to_owned(),
        file: "Moduo-Native_aarch64.zip".to_owned(),
        size: ZIP.len() as u64,
        sha256: hex(&Sha256::digest(ZIP)),
        min_os: "13.0".to_owned(),
        key_id: trusted(seed).0.to_owned(),
    }
}

fn url_for(m: &Manifest) -> String {
    format!(
        "{ORIGIN}/download/native/{}/builds/{}/{}",
        m.channel, m.build, m.file
    )
}

/// An offer of `text`, signed with `seed`, its fields copied from `m`.
fn offer_of(text: &str, seed: u8, m: &Manifest) -> Offer {
    let signature = signing_key(seed).sign(text.as_bytes()).to_bytes();
    Offer {
        build: m.build,
        version: m.version.clone(),
        url: url_for(m),
        manifest: text.to_owned(),
        signature: base64::engine::general_purpose::STANDARD.encode(signature),
    }
}

fn offer(m: &Manifest, seed: u8) -> Offer {
    offer_of(&m.canonical(), seed, m)
}

struct Fixture {
    keys: Vec<TrustedKey>,
    bad: BTreeSet<u64>,
    current_build: u64,
}

impl Fixture {
    fn new(seeds: &[u8]) -> Self {
        Fixture {
            keys: seeds.iter().map(|s| trusted(*s)).collect(),
            bad: BTreeSet::new(),
            current_build: 100,
        }
    }

    fn ctx(&self) -> Context<'_> {
        Context {
            channel: Channel::Staging,
            keys: &self.keys,
            target: "darwin",
            arch: "aarch64",
            current_build: self.current_build,
            bad: &self.bad,
            server_origin: ORIGIN,
        }
    }
}

#[test]
fn accepts_only_a_manifest_a_channel_key_signed() {
    let fixture = Fixture::new(&[1]);
    let m = manifest(1);
    assert_eq!(verify_offer(&fixture.ctx(), &offer(&m, 1)), Ok(m.clone()));

    // A key outside the set signs a manifest that names a trusted key id: refused.
    let forged = offer(&manifest(1), 9);
    assert_eq!(
        verify_offer(&fixture.ctx(), &forged),
        Err(Refusal::BadSignature)
    );

    // Rotation: a set of old + new accepts a manifest from either.
    let both = Fixture::new(&[1, 2]);
    let new = manifest(2);
    assert_eq!(verify_offer(&both.ctx(), &offer(&new, 2)), Ok(new));
    assert_eq!(verify_offer(&both.ctx(), &offer(&m, 1)), Ok(m));
}

#[test]
fn refuses_without_a_channel_key() {
    let fixture = Fixture::new(&[]);
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&manifest(1), 1)),
        Err(Refusal::NoKey)
    );
}

#[test]
fn refuses_a_bad_signature() {
    let fixture = Fixture::new(&[1]);
    let m = manifest(1);
    let good = offer(&m, 1);

    // One byte of the manifest changed after signing.
    let mut tampered = good.clone();
    tampered.manifest = good.manifest.replace("rc.7", "rc.8");
    tampered.version = "2026.1211.0-rc.8".to_owned();
    assert_eq!(
        verify_offer(&fixture.ctx(), &tampered),
        Err(Refusal::BadSignature)
    );

    // Not base64, too short, empty.
    for signature in ["not base64!", "AAAA", ""] {
        let mut o = good.clone();
        o.signature = signature.to_owned();
        assert_eq!(verify_offer(&fixture.ctx(), &o), Err(Refusal::BadSignature));
    }
}

#[test]
fn refuses_a_bad_manifest() {
    let fixture = Fixture::new(&[1]);
    let m = manifest(1);
    let canonical = m.canonical();

    let cases = [
        // Another product's signed JSON (an OTA bundle manifest's kind).
        canonical.replace(MANIFEST_KIND, "moduo-ota-bundle"),
        // An unknown schema.
        canonical.replace("\"schema\":1", "\"schema\":2"),
        // Not canonical: whitespace, then reordered keys.
        canonical.replace(",\"schema\"", ", \"schema\""),
        canonical.replacen(
            "{\"kind\":\"moduo-native-app\",\"schema\":1",
            "{\"schema\":1,\"kind\":\"moduo-native-app\"",
            1,
        ),
        // A file name that leaves its folder, an uppercase hash, a zero build.
        canonical.replace("Moduo-Native_aarch64.zip", "../Moduo-Native_aarch64.zip"),
        canonical.replace(&m.sha256, &m.sha256.to_uppercase()),
        canonical.replace("\"build\":200", "\"build\":0"),
        // Not JSON at all.
        "moduo".to_owned(),
    ];
    for text in cases {
        assert_ne!(text, canonical);
        let o = offer_of(&text, 1, &m);
        assert_eq!(
            verify_offer(&fixture.ctx(), &o),
            Err(Refusal::BadManifest),
            "{text}"
        );
    }

    // A manifest that names a key other than the one that signed it.
    let both = Fixture::new(&[1, 2]);
    let lying = offer(&manifest(2), 1);
    assert_eq!(verify_offer(&both.ctx(), &lying), Err(Refusal::BadManifest));
}

#[test]
fn refuses_the_wrong_channel() {
    let fixture = Fixture::new(&[1]);
    let mut m = manifest(1);
    m.channel = "production".to_owned();
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&m, 1)),
        Err(Refusal::WrongChannel)
    );
}

#[test]
fn refuses_the_wrong_target_or_arch() {
    let fixture = Fixture::new(&[1]);
    let mut m = manifest(1);
    m.target = "windows".to_owned();
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&m, 1)),
        Err(Refusal::WrongTarget)
    );
    let mut m = manifest(1);
    m.arch = "x86_64".to_owned();
    m.file = "Moduo-Native_x86_64.zip".to_owned();
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&m, 1)),
        Err(Refusal::WrongArch)
    );
}

#[test]
fn refuses_an_offer_that_differs_from_its_manifest() {
    let fixture = Fixture::new(&[1]);
    let m = manifest(1);
    let mut o = offer(&m, 1);
    o.build = 201;
    assert_eq!(
        verify_offer(&fixture.ctx(), &o),
        Err(Refusal::OfferMismatch)
    );
    let mut o = offer(&m, 1);
    o.version = "2026.1211.1-rc.7".to_owned();
    assert_eq!(
        verify_offer(&fixture.ctx(), &o),
        Err(Refusal::OfferMismatch)
    );
}

#[test]
fn refuses_a_build_marked_bad() {
    let mut fixture = Fixture::new(&[1]);
    fixture.bad.insert(200);
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&manifest(1), 1)),
        Err(Refusal::MarkedBad)
    );
}

#[test]
fn refuses_a_build_not_newer() {
    for current in [200, 201, u64::MAX] {
        let mut fixture = Fixture::new(&[1]);
        fixture.current_build = current;
        assert_eq!(
            verify_offer(&fixture.ctx(), &offer(&manifest(1), 1)),
            Err(Refusal::NotNewer),
            "current {current}"
        );
    }
}

#[test]
fn refuses_a_url_not_the_servers_own() {
    let fixture = Fixture::new(&[1]);
    let m = manifest(1);
    let good = url_for(&m);
    let urls = [
        good.replace("https://updates.moduo.app", "https://evil.example"),
        good.replace("https://", "http://"),
        good.replace("/native/", "/desktop/"),
        good.replace("/staging/", "/production/"),
        good.replace("/200/", "/199/"),
        good.replace("aarch64.zip", "x86_64.zip"),
        format!("{good}?x=1"),
        format!("{good}/"),
        good.replace("/builds/", "/builds/../builds/"),
    ];
    for url in urls {
        let mut o = offer(&m, 1);
        o.url = url.clone();
        assert_eq!(
            verify_offer(&fixture.ctx(), &o),
            Err(Refusal::BadUrl),
            "{url}"
        );
    }
}

#[test]
fn refusals_come_in_order() {
    // Marked bad and not newer: MarkedBad. Wrong channel and a bad URL: WrongChannel.
    let mut fixture = Fixture::new(&[1]);
    fixture.bad.insert(200);
    fixture.current_build = 300;
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&manifest(1), 1)),
        Err(Refusal::MarkedBad)
    );
    let fixture = Fixture::new(&[1]);
    let mut m = manifest(1);
    m.channel = "production".to_owned();
    let mut o = offer(&m, 1);
    o.url = "https://evil.example/x.zip".to_owned();
    assert_eq!(verify_offer(&fixture.ctx(), &o), Err(Refusal::WrongChannel));
    // No key beats a bad signature.
    let none = Fixture::new(&[]);
    let mut o = offer(&manifest(1), 1);
    o.signature = "garbage".to_owned();
    assert_eq!(verify_offer(&none.ctx(), &o), Err(Refusal::NoKey));
}

#[test]
fn refuses_an_offer_over_the_size_cap_before_downloading() {
    let fixture = Fixture::new(&[1]);
    let mut m = manifest(1);
    m.size = MAX_FILE_BYTES + 1;
    assert_eq!(
        verify_offer(&fixture.ctx(), &offer(&m, 1)),
        Err(Refusal::TooLarge)
    );
}

#[test]
fn refuses_fields_the_signer_would_not_write() {
    let fixture = Fixture::new(&[1]);
    let changes: [fn(&mut Manifest); 6] = [
        |m| m.version = "2026 1211".to_owned(),
        |m| m.version = "2026\"1211".to_owned(),
        |m| m.version = "2026.1211.0-ü".to_owned(),
        |m| m.git_sha = "abc".to_owned(),
        |m| m.git_sha = "0123ABCD".to_owned(),
        |m| m.min_os = "13.0-beta".to_owned(),
    ];
    for change in changes {
        let mut m = manifest(1);
        change(&mut m);
        assert_eq!(
            verify_offer(&fixture.ctx(), &offer(&m, 1)),
            Err(Refusal::BadManifest),
            "{m:?}"
        );
    }
}

#[test]
fn verify_file_accepts_the_file_its_manifest_names() {
    assert_eq!(verify_file(ZIP, &manifest(1)), Ok(()));
}

#[test]
fn verify_file_refuses_a_file_over_the_cap() {
    let mut m = manifest(1);
    m.size = MAX_FILE_BYTES + 1;
    assert_eq!(verify_file(ZIP, &m), Err(Refusal::TooLarge));
}

#[test]
fn verify_file_refuses_a_size_mismatch() {
    assert_eq!(
        verify_file(b"moduo native zip!", &manifest(1)),
        Err(Refusal::SizeMismatch)
    );
    assert_eq!(verify_file(b"", &manifest(1)), Err(Refusal::SizeMismatch));
}

#[test]
fn verify_file_refuses_a_hash_mismatch() {
    // Same size, other bytes.
    assert_eq!(
        verify_file(b"moduo native zap", &manifest(1)),
        Err(Refusal::ChecksumMismatch)
    );
    // The hash must be lowercase hex.
    let mut m = manifest(1);
    m.sha256 = m.sha256.to_uppercase();
    assert_eq!(verify_file(ZIP, &m), Err(Refusal::ChecksumMismatch));
}

#[test]
fn the_shipped_channel_keys_are_valid_points_named_by_their_ids() {
    for channel in [Channel::Staging, Channel::Production] {
        for (id, public) in keys::channel_keys(channel) {
            assert!(ed25519_dalek::VerifyingKey::from_bytes(public).is_ok());
            assert_eq!(*id, keys::key_id(public), "{}", channel.as_str());
        }
    }
    let staging = keys::channel_keys(Channel::Staging);
    let production = keys::channel_keys(Channel::Production);
    assert!(staging
        .iter()
        .all(|s| production.iter().all(|p| s.1 != p.1)));
}
