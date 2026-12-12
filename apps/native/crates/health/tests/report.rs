//! ND-2 (AC3): what a health event may carry. Panic, launch and unclean-exit events carry the
//! build, the machine and the stack; never a person id, a workspace id or anything typed.

use std::sync::Arc;

use moduo_health::{baked, report, Facts, Health, Recorder};
use serde_json::{json, Map, Value};

fn facts() -> Facts {
    Facts {
        version: "2026.1211.0-rc.3".into(),
        build: 1_765_460_000,
        git_sha: "abc1234".into(),
        channel: "staging".into(),
        arch: "aarch64".into(),
        os_version: "15.2".into(),
    }
}

/// Every property a health event may have.
const ALLOWED: [&str; 18] = [
    "version",
    "build",
    "git_sha",
    "channel",
    "arch",
    "os_version",
    "$exception_list",
    "$exception_level",
    "$exception_fingerprint",
    "$exception_panic_file",
    "$exception_panic_line",
    "$exception_panic_column",
    "$debug_images",
    "$lib",
    "$lib_version",
    "crash_report",
    "crash_report_file",
    "crashed_build",
];

/// What the SDK's panic hook builds, plus what a careless caller might add.
fn panic_properties(message: &str) -> Map<String, Value> {
    let value = json!({
        "$exception_list": [{
            "type": "panic",
            "value": message,
            "mechanism": { "type": "panic", "handled": false, "synthetic": false },
            "stacktrace": { "type": "raw", "frames": [{
                "function": "moduo_app::window::poll",
                "filename": "crates/app/src/window.rs",
                "lineno": 42,
                "in_app": true
            }]}
        }],
        "$exception_level": "error",
        "$exception_panic_file": "crates/app/src/window.rs",
        "$exception_panic_line": 42,
        "$exception_panic_column": 9,
        "$debug_images": [{ "type": "macho", "debug_id": "6a2c0d4e-0000-0000-0000-000000000000" }],
        "$lib": "posthog-rs",
        "$lib_version": "1.20.2",
        "$set": { "email": "alice@example.com" },
        "$set_once": { "name": "Alice" },
        "$groups": { "workspace": "ws-7f3a" },
        "person_id": "user-91c2",
        "workspace_id": "ws-7f3a",
        "task_title": "Plan the launch party",
        "$ip": "203.0.113.9"
    });
    let Value::Object(map) = value else {
        unreachable!()
    };
    map
}

#[test]
fn a_panic_report_has_no_person_or_content() {
    let message = format!(
        "called `Option::unwrap()` on a `None` value {}",
        "x".repeat(400)
    );
    let event = report::shape(
        "$exception",
        panic_properties(&message),
        &facts(),
        "install-1",
    )
    .expect("a panic is sent");

    assert_eq!(event.name, "$exception");
    assert_eq!(event.distinct_id, "install-1", "personless: the install id");
    for key in event.properties.keys() {
        assert!(ALLOWED.contains(&key.as_str()), "{key} may not be sent");
    }
    let text = serde_json::to_string(&event.properties).expect("json");
    for (i, secret) in [
        "alice@example.com",
        "Alice",
        "ws-7f3a",
        "user-91c2",
        "launch party",
        "203.0.113.9",
    ]
    .into_iter()
    .enumerate()
    {
        // The message names which value, never the value itself.
        assert!(!text.contains(secret), "private value #{i} leaked");
    }

    let item = &event.properties["$exception_list"][0];
    let value = item["value"].as_str().expect("a message");
    assert!(value.chars().count() <= report::MESSAGE_LIMIT);
    assert_eq!(report::MESSAGE_LIMIT, 200);
    assert!(message.starts_with(value), "the message's start is kept");
    assert_eq!(
        item["stacktrace"]["frames"][0]["function"], "moduo_app::window::poll",
        "the stack is kept"
    );

    let p = &event.properties;
    assert_eq!(p["version"], "2026.1211.0-rc.3");
    assert_eq!(p["build"], 1_765_460_000_u64);
    assert_eq!(p["git_sha"], "abc1234");
    assert_eq!(p["channel"], "staging");
    assert_eq!(p["arch"], "aarch64");
    assert_eq!(p["os_version"], "15.2");
}

#[test]
fn a_shaped_event_shapes_the_same_again() {
    let once = report::shape(
        "$exception",
        panic_properties("boom"),
        &facts(),
        "install-1",
    )
    .expect("sent");
    let twice =
        report::shape("$exception", once.properties.clone(), &facts(), "install-1").expect("sent");
    assert_eq!(once, twice);
}

#[test]
fn only_health_events_leave_the_app() {
    for name in ["$pageview", "$identify", "$groupidentify", "task_created"] {
        assert!(
            report::shape(name, Map::new(), &facts(), "install-1").is_none(),
            "{name} must not be sent"
        );
    }
    for name in ["$exception", "native_launch", "native_unclean_exit"] {
        assert!(report::shape(name, Map::new(), &facts(), "install-1").is_some());
    }
}

#[test]
fn a_launch_is_reported_once_per_run() {
    let dir = tempfile::tempdir().expect("tempdir");
    let recorder = Arc::new(Recorder::default());
    let health = Health::new(dir.path(), facts(), recorder.clone());
    health.launched();
    health.launched();
    let sent = recorder.sent();
    let launches: Vec<_> = sent.iter().filter(|e| e.name == "native_launch").collect();
    assert_eq!(launches.len(), 1);
    assert_eq!(launches[0].distinct_id, health.install_id());
    assert_eq!(launches[0].properties["build"], 1_765_460_000_u64);
    for key in launches[0].properties.keys() {
        assert!(ALLOWED.contains(&key.as_str()), "{key} may not be sent");
    }
}

#[test]
fn without_a_baked_key_health_is_off() {
    assert_eq!(baked::from_values(None, None, false), None);
    assert_eq!(baked::from_values(Some("  "), None, false), None);
    assert_eq!(
        baked::from_values(Some("phc_x"), None, true),
        None,
        "a debug build never reports"
    );
    assert_eq!(
        baked::from_values(Some("phc_x"), None, false),
        Some(baked::Key {
            key: "phc_x".into(),
            host: None
        })
    );
    assert_eq!(
        baked::from_values(Some(" phc_x "), Some(" https://eu.i.posthog.com "), false),
        Some(baked::Key {
            key: "phc_x".into(),
            host: Some("https://eu.i.posthog.com".into())
        })
    );
    assert_eq!(
        baked::from_values(Some("phc_x"), Some(" "), false).and_then(|k| k.host),
        None
    );
    // Tests are debug builds: this binary sends nothing whatever the environment held.
    #[cfg(debug_assertions)]
    assert_eq!(baked::current(), None);
}
