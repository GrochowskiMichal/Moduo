use std::collections::BTreeSet;

use base64::Engine as _;
use ed25519_dalek::{Signer, SigningKey};
use sha2::{Digest, Sha256};

use super::{parse_answer, verify_offer, verify_zip, Answer, Context, Offer, Refusal, MAX_ZIP_BYTES};
use crate::bundle::manifest::Manifest;
use crate::bundle::Channel;

const ORIGIN: &str = "https://updates.moduo.app";
const ZIP: &[u8] = b"PK\x03\x04 a tiny pretend zip";

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn manifest_text(channel: &str, build: u64, min_native_api: u32, zip: &[u8]) -> String {
    format!(
        r#"{{"kind":"moduo-ota-bundle","schema":1,"channel":"{channel}","build":{build},"version":"v{build}","gitSha":"abc1234","minNativeApi":{min_native_api},"zipSha256":"{}","zipSize":{}}}"#,
        hex(&Sha256::digest(zip)),
        zip.len()
    )
}

fn offer_from(key: &SigningKey, text: String, build: u64, min_native_api: u32, channel: &str) -> Offer {
    let signature = base64::engine::general_purpose::STANDARD.encode(key.sign(text.as_bytes()).to_bytes());
    Offer {
        build,
        version: format!("v{build}"),
        min_native_api,
        url: format!("{ORIGIN}/download/desktop/{channel}/bundles/{build}/bundle.zip"),
        manifest: text,
        signature,
    }
}

fn offer(key: &SigningKey, build: u64) -> Offer {
    offer_from(key, manifest_text("staging", build, 1, ZIP), build, 1, "staging")
}

fn ctx<'a>(key: &'a [u8; 32], bad: &'a BTreeSet<u64>) -> Context<'a> {
    Context {
        channel: Channel::Staging,
        key: Some(key),
        current_build: 100,
        native_api: 1,
        bad,
        server_origin: ORIGIN,
    }
}

#[test]
fn parses_each_answer() {
    assert_eq!(parse_answer(204, b""), Ok(Answer::None));
    assert_eq!(parse_answer(200, br#"{"status":"clear"}"#), Ok(Answer::Clear));
    assert_eq!(
        parse_answer(200, br#"{"status":"native_update_required","build":200,"minNativeApi":3}"#),
        Ok(Answer::NativeUpdateRequired { min_native_api: 3 })
    );
    let body = br#"{"status":"update","build":200,"version":"v200","minNativeApi":1,"url":"https://x/y","manifest":"{}","signature":"c2ln"}"#;
    match parse_answer(200, body) {
        Ok(Answer::Update(o)) => assert_eq!((o.build, o.version.as_str(), o.url.as_str()), (200, "v200", "https://x/y")),
        other => panic!("expected an update, got {other:?}"),
    }
    for (status, body) in [(500u16, &b""[..]), (200, b"nope"), (200, br#"{"status":"party"}"#), (404, br#"{"error":"not_found"}"#)] {
        assert_eq!(parse_answer(status, body), Err(Refusal::BadAnswer), "{status} {body:?}");
    }
}

#[test]
fn accepts_a_good_offer() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let bad = BTreeSet::new();
    let m: Manifest = verify_offer(&offer(&key, 200), &ctx(&public, &bad)).expect("verifies");
    assert_eq!(m.build, 200);
    assert_eq!(verify_zip(ZIP, &m), Ok(()));
}

#[test]
fn a_bad_signature_or_no_key_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let other = SigningKey::from_bytes(&[9; 32]).verifying_key().to_bytes();
    let bad = BTreeSet::new();
    assert_eq!(verify_offer(&offer(&key, 200), &ctx(&other, &bad)), Err(Refusal::BadSignature));

    let public = key.verifying_key().to_bytes();
    let mut tampered = offer(&key, 200);
    tampered.manifest = tampered.manifest.replace("abc1234", "evil999");
    assert_eq!(verify_offer(&tampered, &ctx(&public, &bad)), Err(Refusal::BadSignature));

    let mut no_key = ctx(&public, &bad);
    no_key.key = None;
    assert_eq!(verify_offer(&offer(&key, 200), &no_key), Err(Refusal::NoKey));
}

#[test]
fn the_wrong_channel_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let bad = BTreeSet::new();
    let prod = offer_from(&key, manifest_text("production", 200, 1, ZIP), 200, 1, "production");
    assert_eq!(verify_offer(&prod, &ctx(&public, &bad)), Err(Refusal::WrongChannel));
}

#[test]
fn an_offer_that_disagrees_with_its_manifest_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let bad = BTreeSet::new();
    let mut o = offer(&key, 200);
    o.build = 300;
    o.url = format!("{ORIGIN}/download/desktop/staging/bundles/300/bundle.zip");
    assert_eq!(verify_offer(&o, &ctx(&public, &bad)), Err(Refusal::OfferMismatch));
    let mut o = offer(&key, 200);
    o.min_native_api = 0;
    assert_eq!(verify_offer(&o, &ctx(&public, &bad)), Err(Refusal::OfferMismatch));
}

#[test]
fn a_lower_or_bad_build_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let none = BTreeSet::new();
    assert_eq!(verify_offer(&offer(&key, 100), &ctx(&public, &none)), Err(Refusal::NotNewer));
    assert_eq!(verify_offer(&offer(&key, 50), &ctx(&public, &none)), Err(Refusal::NotNewer));
    let bad: BTreeSet<u64> = [200].into_iter().collect();
    assert_eq!(verify_offer(&offer(&key, 200), &ctx(&public, &bad)), Err(Refusal::MarkedBad));
}

#[test]
fn an_unmet_native_api_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let bad = BTreeSet::new();
    let needs_two = offer_from(&key, manifest_text("staging", 200, 2, ZIP), 200, 2, "staging");
    assert_eq!(verify_offer(&needs_two, &ctx(&public, &bad)), Err(Refusal::NeedsNewerNative));
}

#[test]
fn a_zip_from_anywhere_else_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let bad = BTreeSet::new();
    for url in [
        "https://evil.example/download/desktop/staging/bundles/200/bundle.zip",
        "http://updates.moduo.app/download/desktop/staging/bundles/200/bundle.zip",
        "https://updates.moduo.app/download/desktop/staging/bundles/201/bundle.zip",
        "https://updates.moduo.app/download/desktop/production/bundles/200/bundle.zip",
        "https://updates.moduo.app.evil.example/download/desktop/staging/bundles/200/bundle.zip",
    ] {
        let mut o = offer(&key, 200);
        o.url = url.to_string();
        assert_eq!(verify_offer(&o, &ctx(&public, &bad)), Err(Refusal::BadUrl), "{url}");
    }
}

#[test]
fn a_checksum_or_size_mismatch_is_refused() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let bad = BTreeSet::new();
    let m = verify_offer(&offer(&key, 200), &ctx(&public, &bad)).unwrap();
    let mut same_size = ZIP.to_vec();
    same_size[5] ^= 1;
    assert_eq!(verify_zip(&same_size, &m), Err(Refusal::ChecksumMismatch));
    assert_eq!(verify_zip(&ZIP[..ZIP.len() - 1], &m), Err(Refusal::SizeMismatch));
    let mut huge = m.clone();
    huge.zip_size = MAX_ZIP_BYTES + 1;
    assert_eq!(verify_zip(ZIP, &huge), Err(Refusal::TooLarge));
}
