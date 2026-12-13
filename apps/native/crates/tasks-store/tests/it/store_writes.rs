//! NT-8: the Tasks store's writes, ported one to one from `apps/app/src/lib/sync/store.test.ts`
//! (kit `store.fake.spec.ts`, here `support/mod.rs`): the sections one-field rollback (2),
//! offline captures and check-offs (5) and outbox order (1). They live apart from `store.rs`
//! (the reads) for the 32 KB ratchet.
//!
//! Where the TS fires a flush from `enqueue` on its own, the store here runs nothing by itself:
//! the flush is part of `run` (`settled`), so a test that needs a flush in flight spawns `run`.
//! The refused entry's toast is a `Refusal` the store hands out (`take_refusals`): asserted here
//! as the "says why" of AC2, which the TS mocks away.
//!
//! The trap: a write that waited on the device is sent once, in order, under its own id; a
//! refusal takes back only its own change.

use crate::support;

use moduo_sync_kernel::registry::{DisposeOpts, RegisteredStore};
use moduo_tasks_store::device_copy::{CopyMeta, CopyRow, CopyWrite, TableWrite};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, OutboxEntry, Overlay, Sent, StatusInput};
use serde_json::json;
use support::*;
use tokio::task::{spawn_local, LocalSet};

async fn ticks() {
    for _ in 0..5 {
        tokio::task::yield_now().await;
    }
}

fn keep() -> DisposeOpts {
    DisposeOpts {
        persist: true,
        erase: false,
    }
}

fn a_at_5() -> serde_json::Value {
    with(task("a"), json!({"updated_at": at(5)}))
}

fn done(id: &str, task_id: &str) -> OutboxEntry {
    OutboxEntry::status(
        id,
        task_id,
        "done",
        json!({"status": "done", "status_category": "done"}),
    )
}

// ── one-field rollback (AC12.8) ─────────────────────────────────────────────

#[tokio::test]
async fn a_server_refusal_rolls_back_that_one_field_nothing_reloads() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(
            task("a"),
            json!({"title": "Before", "updated_at": at(5)}),
        )],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let reads_before = server.reads().len();

    let title = store.begin(vec![Overlay::patch(
        SyncTable::Tasks,
        "a",
        json!({"title": "Typed"}),
    )]);
    let priority = store.begin(vec![Overlay::patch(
        SyncTable::Tasks,
        "a",
        json!({"priority": "high"}),
    )]);
    title.fail();
    let snap = store.snapshot();
    let shown = snap.tasks.iter().find(|t| t.id == "a").unwrap();
    assert_eq!(shown.title, "Before");
    assert_eq!(shown.priority.map(|p| p.as_str()), Some("high"));
    priority.settle(vec![(
        SyncTable::Tasks,
        vec![with(
            task("a"),
            json!({"title": "Before", "priority": "high", "updated_at": at(6)}),
        )],
    )]);
    ticks().await;
    settled(&store).await;
    assert_eq!(server.reads().len(), reads_before);
}

#[tokio::test]
async fn a_teammates_newer_write_to_the_same_field_wins_once_yours_fails() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(
            task("a"),
            json!({"title": "Before", "updated_at": at(5)}),
        )],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let write = store.begin(vec![Overlay::patch(
        SyncTable::Tasks,
        "a",
        json!({"title": "Mine"}),
    )]);
    store.apply_live(
        SyncTable::Tasks,
        LiveChange::Upsert(with(
            task("a"),
            json!({"title": "Theirs", "updated_at": at(9)}),
        )),
    );
    assert_eq!(title_of(&store, "a").as_deref(), Some("Mine"));
    write.fail();
    assert_eq!(title_of(&store, "a").as_deref(), Some("Theirs"));
}

// ── offline: captures and check-offs (default g) ────────────────────────────

#[tokio::test]
async fn an_older_builds_copy_is_read_again_but_what_waited_in_it_is_still_sent() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![a_at_5()]);
    let (_dir, copies) = copies();
    let stale = task("stale-from-old-build");
    copies
        .write(
            ME,
            WS,
            CopyWrite {
                tables: vec![(
                    "tasks".into(),
                    TableWrite {
                        upserts: vec![CopyRow {
                            id: "stale-from-old-build".into(),
                            stamp: Some(at(1)),
                            json: stale.to_string(),
                        }],
                        cursor: Some(Some(at(1))),
                        ..TableWrite::default()
                    },
                )],
                meta: Some(CopyMeta {
                    version: 0,
                    rest_loaded: true,
                    full_read_at: None,
                }),
                outbox: Some(vec![OutboxEntry::create(
                    "op-old",
                    with(task("waited"), json!({"title": "Waited"})),
                )
                .to_row()]),
            },
        )
        .await
        .unwrap();
    let store = new_store(&server, &copies, timing());
    let hold = store.acquire();
    settled(&store).await;
    assert_eq!(server.created(), ["waited"]);
    assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "waited"]);
    hold.release();
}

#[tokio::test]
async fn what_waited_on_the_device_is_sent_after_a_reload_once() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![a_at_5()]);
    let (_dir, copies) = copies();
    let (first, first_hold) = make_store(&server, &copies);
    settled(&first).await;
    server.go_offline();
    first.went_offline();
    first.enqueue(OutboxEntry::create(
        "op-1",
        with(task("kept"), json!({"title": "Kept"})),
    ));
    first_hold.release();
    first.when_persisted().await;
    first.dispose(keep());

    // Reopened (the app reloaded), the network back.
    server.go_online();
    let store = new_store(&server, &copies, timing());
    let hold = store.acquire();
    settled(&store).await;
    assert_eq!(store.snapshot().pending, 0);
    assert_eq!(server.created(), ["kept"]);
    assert_eq!(title_of(&store, "kept").as_deref(), Some("Kept"));
    hold.release();
}

#[tokio::test]
async fn a_capture_queued_before_the_copy_is_read_shows_once_and_is_sent_once_with_the_copys() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![a_at_5()]);
    let (_dir, copies) = copies();
    let (first, first_hold) = make_store(&server, &copies);
    settled(&first).await;
    server.go_offline();
    first.went_offline();
    first.enqueue(OutboxEntry::create(
        "op-old",
        with(task("old"), json!({"title": "Old"})),
    ));
    first_hold.release();
    first.when_persisted().await;
    first.dispose(keep());

    // The next store queues a capture before it was ever held (no copy read yet).
    let store = new_store(&server, &copies, timing());
    store.enqueue(OutboxEntry::create(
        "op-new",
        with(task("new"), json!({"title": "New"})),
    ));
    store.when_persisted().await;
    server.go_online();
    let hold = store.acquire();
    settled(&store).await;
    assert_eq!(store.snapshot().pending, 0);
    assert_eq!(sorted(server.created()), ["new", "old"]);
    assert_eq!(
        store
            .snapshot()
            .tasks
            .iter()
            .filter(|t| t.id == "new")
            .count(),
        1
    );
    hold.release();
}

#[tokio::test]
async fn queue_on_the_device_and_flush_in_order_on_reconnect_without_duplicates() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![a_at_5()]);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;

    server.go_offline();
    store.went_offline();
    assert!(store.snapshot().offline);
    store.enqueue(OutboxEntry::create(
        "op-1",
        with(task("new-1"), json!({"title": "Call the bank"})),
    ));
    store.enqueue(done("op-2", "a"));
    assert_eq!(store.snapshot().pending, 2);
    assert_eq!(title_of(&store, "new-1").as_deref(), Some("Call the bank"));
    assert_eq!(status_of(&store, "a").as_deref(), Some("done"));
    // Kept with the device copy, so a reload offline still has them.
    store.when_persisted().await;
    assert_eq!(copies.read(ME, WS).await.unwrap().unwrap().outbox.len(), 2);

    // A flush attempt while still offline sends nothing.
    store.flush().await;
    assert!(server.created().is_empty());

    server.go_online();
    store.sync_now().await;
    settled(&store).await;
    let snap = store.snapshot();
    assert!(!snap.offline);
    assert_eq!(snap.pending, 0);
    assert_eq!(server.created(), ["new-1"]);
    assert_eq!(
        server.status_calls(),
        [("a".to_string(), "done".to_string())]
    );
    assert_eq!(server.count(SyncTable::Tasks, "new-1"), 1);
    assert_eq!(status_of(&store, "a").as_deref(), Some("done"));

    // Sent again (an answer lost on the way): still one task.
    store.enqueue(OutboxEntry::create(
        "op-3",
        with(task("new-1"), json!({"title": "Call the bank"})),
    ));
    settled(&store).await;
    assert_eq!(server.count(SyncTable::Tasks, "new-1"), 1);
}

#[tokio::test]
async fn a_queued_change_the_server_refuses_is_dropped_and_shows_the_servers_row() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![a_at_5()]);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    store.went_offline();
    store.enqueue(OutboxEntry::status(
        "op-1",
        "gone",
        "done",
        json!({"status": "done"}),
    ));
    store.enqueue(done("op-2", "a"));
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(store.snapshot().pending, 0);
    let called: Vec<String> = server.status_calls().into_iter().map(|c| c.0).collect();
    assert_eq!(called, ["a"]);
    // Says why, in the server's words (a toast in the app), and is not tried again.
    let refused = store.take_refusals();
    assert_eq!(refused.len(), 1);
    assert_eq!(refused[0].why, "No such task.");
}

// ── outbox order (a live write never jumps a waiting one) ───────────────────

#[tokio::test]
async fn a_check_off_made_while_an_older_one_for_the_same_task_is_flushing_waits_behind_it() {
    LocalSet::new()
        .run_until(async {
            let server = Fake::new();
            server.set(SyncTable::Tasks, vec![a_at_5()]);
            let (_dir, copies) = copies();
            let (store, _hold) = make_store(&server, &copies);
            settled(&store).await;

            // Hold the server's answer to the first (queued) status write.
            let mut held = server.hold_next_status();

            // An older check-off waits in the outbox; the flush is sending it now.
            store.enqueue(done("op-old", "a"));
            let flushing = spawn_local({
                let store = store.clone();
                async move { settled(&store).await }
            });
            ticks().await;
            assert!(store.has_outbox_entries("a"));

            // The person un-checks it before that answer comes back.
            let sent = store
                .send_status(StatusInput::new(
                    "a",
                    "todo",
                    json!({"status": "todo", "status_category": "todo"}),
                ))
                .await;
            assert_eq!(sent, Ok(Sent::Queued));

            held.let_through();
            flushing.await.unwrap();
            settled(&store).await;
            // In the order they were made: the newer change is the one that stays.
            assert_eq!(server.statuses(), ["done", "todo"]);
            assert_eq!(
                server.field(SyncTable::Tasks, "a", "status").as_deref(),
                Some("todo")
            );
            assert_eq!(store.snapshot().pending, 0);
        })
        .await;
}
