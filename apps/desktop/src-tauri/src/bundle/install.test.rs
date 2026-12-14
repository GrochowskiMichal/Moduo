use std::fs;
use std::io::Write;
use std::path::PathBuf;

use base64::Engine as _;
use ed25519_dalek::{Signer, SigningKey};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;

use super::{extract, install, InstallError};
use crate::bundle::manifest::Manifest;
use crate::bundle::startup::{inspect_dir, Inspection};
use crate::bundle::Channel;

fn temp_dir() -> PathBuf {
    std::env::temp_dir().join(format!("moduo-ota-install-{}", uuid::Uuid::new_v4()))
}

fn zip_of(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    {
        let mut w = zip::ZipWriter::new(&mut out);
        for (name, bytes) in entries {
            if name.ends_with('/') {
                w.add_directory(*name, SimpleFileOptions::default()).unwrap();
            } else {
                w.start_file(*name, SimpleFileOptions::default()).unwrap();
                w.write_all(bytes).unwrap();
            }
        }
        w.finish().unwrap();
    }
    out.into_inner()
}

const GOOD: &[(&str, &[u8])] = &[
    ("index.html", b"<html></html>"),
    ("static/", b""),
    ("static/js/index.1a2b.js", b"console.log(1)"),
    ("bundle-manifest.json", br#"{"build":200}"#),
];

#[test]
fn extracts_every_file_and_lists_it() {
    let site = temp_dir().join("site");
    let files = extract(&zip_of(GOOD), &site).expect("extracts");
    let listed: Vec<(&str, u64)> = files.iter().map(|f| (f.path.as_str(), f.size)).collect();
    assert_eq!(
        listed,
        vec![("bundle-manifest.json", 13), ("index.html", 13), ("static/js/index.1a2b.js", 14)]
    );
    assert_eq!(fs::read(site.join("static/js/index.1a2b.js")).unwrap(), b"console.log(1)");
    fs::remove_dir_all(site.parent().unwrap()).ok();
}

#[test]
fn refuses_unsafe_entries_before_writing_anything() {
    for bad in ["../evil.txt", "/etc/evil", "static/../../evil", "a\\b.js", "C:/evil.js", "./index.html"] {
        let root = temp_dir();
        let site = root.join("site");
        let mut entries = GOOD.to_vec();
        entries.push((bad, b"x"));
        let result = extract(&zip_of(&entries), &site);
        assert!(matches!(result, Err(InstallError::UnsafeEntry(_))), "{bad}: {result:?}");
        assert!(!root.join("evil.txt").exists());
        assert!(!site.join("index.html").exists(), "{bad}: nothing may be written");
        fs::remove_dir_all(&root).ok();
    }
}

#[test]
fn refuses_symlinks() {
    let mut out = std::io::Cursor::new(Vec::new());
    {
        let mut w = zip::ZipWriter::new(&mut out);
        w.start_file("index.html", SimpleFileOptions::default()).unwrap();
        w.write_all(b"<html></html>").unwrap();
        w.add_symlink("passwd", "/etc/passwd", SimpleFileOptions::default()).unwrap();
        w.finish().unwrap();
    }
    let root = temp_dir();
    let result = extract(&out.into_inner(), &root.join("site"));
    assert!(matches!(result, Err(InstallError::UnsafeEntry(_))), "{result:?}");
    fs::remove_dir_all(&root).ok();
}

#[test]
fn refuses_a_zip_without_index_html_or_that_doesnt_read() {
    let root = temp_dir();
    assert_eq!(
        extract(&zip_of(&[("app.js", b"1")]), &root.join("a")),
        Err(InstallError::NoEntrypoint)
    );
    assert_eq!(extract(b"not a zip", &root.join("b")), Err(InstallError::BadZip));
    fs::remove_dir_all(&root).ok();
}

#[test]
fn installs_a_bundle_that_startup_accepts() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let public = key.verifying_key().to_bytes();
    let zip = zip_of(GOOD);
    let hex: String = Sha256::digest(&zip).iter().map(|b| format!("{b:02x}")).collect();
    let text = format!(
        r#"{{"kind":"moduo-ota-bundle","schema":1,"channel":"staging","build":200,"version":"v200","gitSha":"abc1234","minNativeApi":1,"zipSha256":"{hex}","zipSize":{}}}"#,
        zip.len()
    );
    let signature = base64::engine::general_purpose::STANDARD.encode(key.sign(text.as_bytes()).to_bytes());
    let manifest = Manifest::parse(text.as_bytes()).unwrap();
    let channel_dir = temp_dir();

    // A partial left by an interrupted earlier attempt is replaced.
    fs::create_dir_all(channel_dir.join("200.partial/site")).unwrap();
    fs::write(channel_dir.join("200.partial/site/stale.js"), b"old").unwrap();

    let dir = install(&channel_dir, &manifest, &text, &signature, &zip).expect("installs");
    assert_eq!(dir, channel_dir.join("200"));
    assert!(!channel_dir.join("200.partial").exists());
    assert!(!dir.join("site/stale.js").exists());
    assert_eq!(fs::read_to_string(dir.join("manifest.json")).unwrap(), text);
    assert_eq!(
        inspect_dir(&dir, 200, Channel::Staging, Some(&public)),
        Ok(Inspection { build: 200, min_native_api: 1, version: "v200".into() })
    );

    // Installing the same build again replaces it cleanly.
    install(&channel_dir, &manifest, &text, &signature, &zip).expect("reinstalls");
    assert!(inspect_dir(&dir, 200, Channel::Staging, Some(&public)).is_ok());
    fs::remove_dir_all(&channel_dir).ok();
}

#[test]
fn a_failed_install_leaves_nothing_behind() {
    let channel_dir = temp_dir();
    let text = r#"{"kind":"moduo-ota-bundle","schema":1,"channel":"staging","build":300,"version":"v300","gitSha":"x","minNativeApi":1,"zipSha256":"00","zipSize":1}"#;
    let manifest = Manifest::parse(text.as_bytes()).unwrap();
    let evil = zip_of(&[("index.html", b"<html></html>"), ("../evil.txt", b"x")]);
    assert!(install(&channel_dir, &manifest, text, "c2ln", &evil).is_err());
    assert!(!channel_dir.join("300.partial").exists());
    assert!(!channel_dir.join("300").exists());
    fs::remove_dir_all(&channel_dir).ok();
}
