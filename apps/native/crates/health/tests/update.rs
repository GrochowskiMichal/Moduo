//! ND-6: an update the app refused is reported as one personless `native_update_rejected`
//! event, carrying the refused build and why, beside the usual build and machine facts.

use std::sync::Arc;

use moduo_health::{report, Facts, Health, Recorder};
use serde_json::Map;

fn facts() -> Facts {
    Facts {
        version: "2026.1211.0-rc.3".into(),
        build: 100,
        git_sha: "abc1234".into(),
        channel: "staging".into(),
        arch: "aarch64".into(),
        os_version: "15.2".into(),
    }
}

#[test]
fn an_update_rejection_is_one_personless_event() {
    let dir = tempfile::tempdir().expect("tempdir");
    let recorder = Arc::new(Recorder::default());
    let health = Health::new(dir.path(), facts(), recorder.clone());
    health.update_rejected(200, "Download(ChecksumMismatch)");

    let sent = recorder.sent();
    assert_eq!(sent.len(), 1);
    let event = &sent[0];
    assert_eq!(event.name, "native_update_rejected");
    assert_eq!(event.distinct_id, health.install_id());
    assert_eq!(event.properties["rejected_build"], 200);
    assert_eq!(event.properties["reason"], "Download(ChecksumMismatch)");
    assert_eq!(event.properties["build"], 100);
    let allowed = [
        "version",
        "build",
        "git_sha",
        "channel",
        "arch",
        "os_version",
        "rejected_build",
        "reason",
    ];
    for key in event.properties.keys() {
        assert!(allowed.contains(&key.as_str()), "{key} may not be sent");
    }
    assert!(report::shape("native_update_rejected", Map::new(), &facts(), "i").is_some());
}
