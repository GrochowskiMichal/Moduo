//! A held row that goes and comes back inside one journal window, while a pending remove hides it,
//! must be numbered last, as the held rows put it (validator, PR #1175).
use crate::support;

use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, Overlay, Timing};
use serde_json::json;
use support::*;

fn t(id: &str, n: u32) -> serde_json::Value {
    with(
        task(id),
        json!({"title": id, "bucket_id": "inbox", "updated_at": at(n), "position": "a0"}),
    )
}

#[test]
fn a_hidden_row_that_went_and_came_back_is_numbered_last() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let slow = Timing {
        publish_ms: 1_000_000_000,
        bulk_publish_ms: 1_000_000_000,
        ..timing()
    };
    let store = new_store(&server, &copies, slow);
    store.apply_live(SyncTable::Tasks, LiveChange::Upsert(t("x", 1)));
    store.apply_live(SyncTable::Tasks, LiveChange::Upsert(t("y", 2)));
    let _ = store.snapshot();
    let w = store.begin(vec![Overlay::remove(SyncTable::Tasks, "x")]);
    let _ = store.snapshot();
    // One window: x goes and comes back (a Realtime delete then insert) while hidden.
    store.apply_live(SyncTable::Tasks, LiveChange::Delete("x".into()));
    store.apply_live(SyncTable::Tasks, LiveChange::Upsert(t("x", 3)));
    let _ = store.snapshot();
    w.fail();
    let now = store.snapshot();
    let rebuilt = store.snapshot_rebuilt();
    assert_eq!(now.tasks, rebuilt.tasks, "tasks");
    assert_eq!(now.indexes, rebuilt.indexes, "indexes");
}
