//! NT-19 contract: the `preferences` domain follows the person (`prefs-sync.ts`, owner-aware last
//! write wins; the server keeps the newer stamp on every write, `prefs_op_set`). The brief's five
//! cases, against an in-memory server.

use std::cell::RefCell;

use moduo_app::prefs::sync::{
    is_newer, push_local_change, reconcile, CloudDomain, LocalPrefs, PrefsServer, SyncMeta,
};
use serde_json::{json, Value};

#[derive(Default)]
struct Server {
    row: RefCell<Option<CloudDomain>>,
    offline: RefCell<bool>,
    writes: RefCell<Vec<(Value, String)>>,
}

impl PrefsServer for Server {
    async fn read(&self) -> Result<Option<CloudDomain>, ()> {
        if *self.offline.borrow() {
            return Err(());
        }
        Ok(self.row.borrow().clone())
    }

    async fn write(&self, value: &Value, updated_at: &str) -> Result<Option<CloudDomain>, ()> {
        if *self.offline.borrow() {
            return Err(());
        }
        self.writes
            .borrow_mut()
            .push((value.clone(), updated_at.to_string()));
        // The server keeps the newer stamp (prefs_op_set).
        let keep_old = self
            .row
            .borrow()
            .as_ref()
            .is_some_and(|r| !is_newer(updated_at, &r.updated_at));
        if !keep_old {
            *self.row.borrow_mut() = Some(CloudDomain {
                value: value.clone(),
                updated_at: updated_at.to_string(),
            });
        }
        Ok(self.row.borrow().clone())
    }
}

fn local(user: Option<&str>, at: Option<&str>, dirty: bool, value: Value) -> LocalPrefs {
    LocalPrefs {
        value,
        meta: SyncMeta {
            user_id: user.map(String::from),
            updated_at: at.map(String::from),
            dirty,
        },
    }
}

fn cloud(value: Value, at: &str) -> Option<CloudDomain> {
    Some(CloudDomain {
        value,
        updated_at: at.into(),
    })
}

fn block_on<F: std::future::Future>(f: F) -> F::Output {
    futures::executor::block_on(f)
}

#[test]
fn a_newer_server_value_replaces_the_local_one() {
    let s = Server::default();
    *s.row.borrow_mut() = cloud(json!({"a": 2}), "2026-11-29T11:00:00Z");
    let mut l = local(
        Some("u1"),
        Some("2026-11-29T10:00:00Z"),
        false,
        json!({"a": 1}),
    );
    block_on(reconcile(&s, &mut l, "u1", &json!({}))).unwrap();
    assert_eq!(l.value, json!({"a": 2}));
    assert_eq!(l.meta.updated_at.as_deref(), Some("2026-11-29T11:00:00Z"));
    assert!(s.writes.borrow().is_empty(), "nothing pushed");
}

#[test]
fn a_newer_local_value_is_pushed() {
    let s = Server::default();
    *s.row.borrow_mut() = cloud(json!({"a": 2}), "2026-11-29T11:00:00Z");
    let mut l = local(
        Some("u1"),
        Some("2026-11-29T12:00:00Z"),
        true,
        json!({"a": 3}),
    );
    block_on(reconcile(&s, &mut l, "u1", &json!({}))).unwrap();
    assert_eq!(
        *s.writes.borrow(),
        vec![(json!({"a": 3}), "2026-11-29T12:00:00Z".to_string())]
    );
    assert!(!l.meta.dirty);
    assert_eq!(s.row.borrow().as_ref().unwrap().value, json!({"a": 3}));
}

#[test]
fn an_offline_change_is_pushed_on_reconnect() {
    let s = Server::default();
    *s.row.borrow_mut() = cloud(json!({"a": 1}), "2026-11-29T09:00:00Z");
    *s.offline.borrow_mut() = true;
    let mut l = local(
        Some("u1"),
        Some("2026-11-29T09:00:00Z"),
        false,
        json!({"a": 1}),
    );
    block_on(push_local_change(
        &s,
        &mut l,
        Some("u1"),
        json!({"a": 5}),
        "2026-11-29T10:00:00Z",
    ));
    assert!(l.meta.dirty, "kept as owed while offline");
    assert_eq!(l.value, json!({"a": 5}), "shown at once");
    *s.offline.borrow_mut() = false;
    block_on(reconcile(&s, &mut l, "u1", &json!({}))).unwrap();
    assert_eq!(s.row.borrow().as_ref().unwrap().value, json!({"a": 5}));
    assert!(!l.meta.dirty);
}

#[test]
fn another_persons_local_value_is_never_pushed() {
    let s = Server::default();
    let mut l = local(
        Some("u2"),
        Some("2026-11-29T12:00:00Z"),
        true,
        json!({"secret": true}),
    );
    let defaults = json!({"tasksFolds": {}});
    block_on(reconcile(&s, &mut l, "u1", &defaults)).unwrap();
    assert!(
        s.writes
            .borrow()
            .iter()
            .all(|(v, _)| v != &json!({"secret": true})),
        "u2's copy never reaches u1's row"
    );
    assert_eq!(l.value, defaults, "u1 starts from the defaults");
    assert_eq!(l.meta.user_id.as_deref(), Some("u1"));
    // With a cloud copy, the account's copy wins over another person's local one.
    let s2 = Server::default();
    *s2.row.borrow_mut() = cloud(json!({"mine": 1}), "2026-11-28T00:00:00Z");
    let mut l2 = local(
        Some("u2"),
        Some("2026-11-29T12:00:00Z"),
        true,
        json!({"secret": true}),
    );
    block_on(reconcile(&s2, &mut l2, "u1", &defaults)).unwrap();
    assert_eq!(l2.value, json!({"mine": 1}));
    assert!(s2.writes.borrow().is_empty());
}

#[test]
fn stamps_compare_as_instants_not_as_text() {
    // Postgres echoes timestamptz in its own format: "+00:00", a space, an hour offset.
    assert!(is_newer(
        "2026-11-29T10:00:00.5Z",
        "2026-11-29T10:00:00+00:00"
    ));
    assert!(
        !is_newer("2026-11-29 11:00:00+01", "2026-11-29T10:00:00Z"),
        "the same instant"
    );
    assert!(is_newer(
        "2026-11-29T09:30:00-01:00",
        "2026-11-29T10:00:00Z"
    ));
    assert!(
        !is_newer("garbage", "2026-11-29T10:00:00Z"),
        "an unreadable stamp is oldest"
    );
}
