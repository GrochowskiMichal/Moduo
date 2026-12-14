use std::fs;
use std::path::PathBuf;

use super::{BundleFile, CompletionRecord};
use crate::bundle::startup::Rejection;

fn temp_site() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-ota-completion-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(dir.join("assets")).unwrap();
    fs::write(dir.join("index.html"), b"<html></html>").unwrap();
    fs::write(dir.join("assets/app.1a2b.js"), b"console.log(1)").unwrap();
    dir
}

fn record() -> CompletionRecord {
    CompletionRecord {
        build: 7,
        files: vec![
            BundleFile { path: "index.html".into(), size: 13 },
            BundleFile { path: "assets/app.1a2b.js".into(), size: 14 },
        ],
    }
}

#[test]
fn round_trips() {
    let r = record();
    assert_eq!(CompletionRecord::parse(&r.render()), Some(r));
    assert_eq!(CompletionRecord::parse(b"{\"build\":7,\"files\":["), None);
    assert_eq!(CompletionRecord::parse(b""), None);
}

#[test]
fn an_intact_bundle_passes() {
    let site = temp_site();
    assert_eq!(record().check(&site), Ok(()));
    fs::remove_dir_all(site).ok();
}

#[test]
fn a_missing_or_resized_file_is_refused() {
    let site = temp_site();
    fs::remove_file(site.join("assets/app.1a2b.js")).unwrap();
    assert_eq!(record().check(&site), Err(Rejection::FilesMissing));

    let site2 = temp_site();
    fs::write(site2.join("index.html"), b"<html>changed</html>").unwrap();
    assert_eq!(record().check(&site2), Err(Rejection::FilesMissing));
    fs::remove_dir_all(site).ok();
    fs::remove_dir_all(site2).ok();
}

#[test]
fn a_record_without_index_or_with_unsafe_paths_is_refused() {
    let site = temp_site();
    let mut no_index = record();
    no_index.files.remove(0);
    assert_eq!(no_index.check(&site), Err(Rejection::ExtractionIncomplete));

    for bad in ["../outside.js", "/etc/passwd", "assets/../index.html", "a\\b.js", "", "./index.html"] {
        let mut r = record();
        r.files.push(BundleFile { path: bad.into(), size: 0 });
        assert_eq!(r.check(&site), Err(Rejection::ExtractionIncomplete), "path {bad:?}");
    }
    fs::remove_dir_all(site).ok();
}
