use super::{BuiltinManifest, Manifest};

const VALID: &str = r#"{"kind":"moduo-ota-bundle","schema":1,"channel":"staging","build":1764500000,"version":"1.4.0","gitSha":"abc1234","minNativeApi":1,"zipSha256":"00ff","zipSize":42}"#;

#[test]
fn parses_a_valid_manifest() {
    let m = Manifest::parse(VALID.as_bytes()).expect("valid manifest");
    assert_eq!(m.channel, "staging");
    assert_eq!(m.build, 1_764_500_000);
    assert_eq!(m.version, "1.4.0");
    assert_eq!(m.git_sha, "abc1234");
    assert_eq!(m.min_native_api, 1);
    assert_eq!(m.zip_sha256, "00ff");
    assert_eq!(m.zip_size, 42);
}

#[test]
fn refuses_another_kind_schema_or_garbage() {
    assert!(Manifest::parse(VALID.replace("moduo-ota-bundle", "tauri-update").as_bytes()).is_none());
    assert!(Manifest::parse(VALID.replace(r#""schema":1"#, r#""schema":2"#).as_bytes()).is_none());
    assert!(Manifest::parse(VALID.replace(r#""minNativeApi":1,"#, "").as_bytes()).is_none());
    assert!(Manifest::parse(b"not json").is_none());
    assert!(Manifest::parse(b"").is_none());
}

#[test]
fn builtin_build_defaults_to_zero() {
    assert_eq!(BuiltinManifest::build_of(None), 0);
    assert_eq!(BuiltinManifest::build_of(Some(b"{oops")), 0);
    assert_eq!(
        BuiltinManifest::build_of(Some(br#"{"build":1764400000,"version":"1.3.0","gitSha":"x","minNativeApi":1}"#)),
        1_764_400_000
    );
}
