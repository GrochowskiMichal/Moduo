//! NT-8 review (second pass): the offline retry waits (3 s doubling to the retry time, starting
//! over once back online), and a queued refusal takes back only its own change.
//!
//! The trap: a refusal must never roll back a change it doesn't own.

use crate::support;

use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{OutboxEntry, Timing};
use serde_json::json;
use support::*;

fn done(id: &str, task_id: &str) -> OutboxEntry {
    OutboxEntry::status(
        id,
        task_id,
        "done",
        json!({"status": "done", "status_category": "done"}),
    )
}

#[tokio::test]
async fn the_offline_retry_waits_3_6_12_then_20_s_and_start_over_once_online() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let store = new_store(
        &server,
        &copies,
        Timing {
            retry_ms: 20_000,
            ..timing()
        },
    );
    let _hold = store.acquire();
    settled(&store).await;
    assert_eq!(store.retry_in_ms(), None);
    server.go_offline();
    store.went_offline();
    let waits: Vec<Option<u64>> = (0..5).map(|_| store.retry_in_ms()).collect();
    assert_eq!(
        waits,
        [
            Some(3_000),
            Some(6_000),
            Some(12_000),
            Some(20_000),
            Some(20_000)
        ]
    );
    server.go_online();
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(store.retry_in_ms(), None);
    // Offline again: the waits start over.
    server.go_offline();
    store.went_offline();
    assert_eq!(store.retry_in_ms(), Some(3_000));
}

#[tokio::test]
async fn a_queued_refusal_rolls_back_only_its_own_change() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![
            with(task("a"), json!({"updated_at": at(5)})),
            with(task("b"), json!({"updated_at": at(5)})),
        ],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    store.went_offline();
    store.enqueue(done("op-a", "a"));
    store.enqueue(done("op-b", "b"));
    // Both changes show at once.
    assert_eq!(status_of(&store, "a").as_deref(), Some("done"));
    assert_eq!(status_of(&store, "b").as_deref(), Some("done"));
    // The server lost "a" meanwhile: its check-off is refused.
    server.edit(SyncTable::Tasks, |rows| rows.retain(|r| r["id"] != "a"));
    store.sync_now().await;
    settled(&store).await;
    let refused = store.take_refusals();
    assert_eq!(refused.len(), 1);
    // Only "a" goes back; "b" stays done.
    assert_eq!(status_of(&store, "a").as_deref(), Some("todo"));
    assert_eq!(status_of(&store, "b").as_deref(), Some("done"));
    assert_eq!(store.snapshot().pending, 0);
}
