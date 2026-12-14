//! NT-31 contract: a selection's change as one store write and one Undo, against a fake server and
//! a real store. Ported from `apps/app/src/features/tasks/commands/`:
//! `bulk-write.509-2.variant.test.ts` (3) and `bulk.capture-saving.test.ts` (3 of 5).
//!
//! Not ported (their commands come with their own blocks, "Not in this block"):
//!   - capture-saving's "Focus on a selection…" (`bulkQueue`: the Focus queue's block);
//!   - capture-saving's "Waiting on for a selection…" (`bulkWaiting`: Waiting on's block).
//!
//! The traps: a live status write never jumps an older check-off still on its way (MOD-561), a
//! selection's change never goes live for a task whose capture still saves, and bulk work never
//! stops at the first refusal.

use crate::support;

use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_commands::BulkWriteOptions;
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::OutboxEntry;
use serde_json::json;
use support::*;
use tokio::task::{spawn_local, LocalSet};

fn status_write(id: &str, key: StatusKey) -> BulkWrite {
    BulkWrite {
        task_id: id.into(),
        status: Some(key),
        ..BulkWrite::default()
    }
}

fn label(text: &'static str) -> BulkWriteOptions {
    BulkWriteOptions::new(move |_, _| text.to_string())
}

fn old_check_off() -> OutboxEntry {
    OutboxEntry::status(
        "op-old",
        "a",
        "done",
        json!({"status": "done", "status_category": "done"}),
    )
}

// ── bulk-write.509-2.variant.test.ts: a live status write jumps a waiting check-off ──

async fn mount_with_flushing_check_off() -> (
    Mounted,
    futures_channel::oneshot::Sender<()>,
    tokio::task::JoinHandle<()>,
) {
    let fake = Fake::new(vec![task("a", "a")]);
    let gate = fake.hold_first_status();
    let m = mount(&fake).await;
    m.store.enqueue(old_check_off());
    let flush = spawn_flush(&m.store);
    ticks().await;
    assert!(m.store.has_outbox_entries("a"));
    (m, gate, flush)
}

#[tokio::test]
async fn a_bulk_to_do_on_a_task_whose_check_off_is_still_flushing_stays_to_do() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_check_off().await;
            let c = m.cmds.clone();
            let bulk = spawn_local(async move {
                c.bulk_write(
                    &[status_write("a", StatusKey::Todo)],
                    label("Moved to To do"),
                )
                .await
            });
            ticks().await;
            let _ = gate.send(());
            let _ = bulk.await;
            let _ = flush.await;
            m.store.flush().await;
            ticks().await;
            // In the order they were made: the newer change is the one that stays.
            assert_eq!(m.fake.field("a", "status"), "todo");
        })
        .await;
}

#[tokio::test]
async fn undo_of_that_bulk_change_puts_the_check_off_back_after_both_have_landed() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_check_off().await;
            m.said.clear();
            let c = m.cmds.clone();
            let bulk = spawn_local(async move {
                c.bulk_write(
                    &[status_write("a", StatusKey::Todo)],
                    label("Moved to To do"),
                )
                .await
            });
            ticks().await;
            let _ = gate.send(());
            let _ = bulk.await;
            let _ = flush.await;
            m.store.flush().await;
            ticks().await;
            assert_eq!(m.said.undo_labels(), vec!["Moved to To do"]);
            let undo = m.said.take_undo(0);
            undo().await;
            m.store.flush().await;
            ticks().await;
            // done (the old check-off), todo (the bulk change), done (its Undo), in that order.
            let statuses: Vec<String> = m
                .fake
                .log()
                .into_iter()
                .filter(|l| l.starts_with("status "))
                .collect();
            assert_eq!(statuses, vec!["status done", "status todo", "status done"]);
            assert_eq!(m.fake.field("a", "status"), "done");
            // Undo offers nothing to undo again.
            assert_eq!(m.said.undos.borrow().len(), 1);
        })
        .await;
}

#[tokio::test]
async fn a_board_drop_into_to_do_on_a_task_whose_check_off_is_still_flushing_stays_to_do() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_check_off().await;
            let c = m.cmds.clone();
            let dropped = spawn_local(async move {
                c.drop_task(&status_write("a", StatusKey::Todo), "Moved")
                    .await
            });
            ticks().await;
            let _ = gate.send(());
            let saved = dropped.await.unwrap();
            let _ = flush.await;
            m.store.flush().await;
            ticks().await;
            assert!(saved, "the drop saved once its turn came");
            assert_eq!(m.fake.field("a", "status"), "todo");
        })
        .await;
}

// ── bulk.capture-saving.test.ts: a selection's change waits for a capture still saving ──

async fn mount_with_flushing_capture() -> (
    Mounted,
    futures_channel::oneshot::Sender<()>,
    tokio::task::JoinHandle<()>,
) {
    let fake = Fake::new(vec![task("a", "a")]);
    let gate = fake.hold_first_create();
    let m = mount(&fake).await;
    let flush = flushing_capture(&m, task("n", "Call Ana")).await;
    m.said.clear();
    (m, gate, flush)
}

async fn release(
    m: &Mounted,
    gate: futures_channel::oneshot::Sender<()>,
    flush: tokio::task::JoinHandle<()>,
) {
    let _ = gate.send(());
    ticks().await;
    let _ = flush.await;
    m.store.flush().await;
    ticks().await;
}

#[tokio::test]
async fn a_bulk_field_edit_leaves_the_saving_task_out_and_saves_the_rest() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let high = |id: &str| BulkWrite {
                task_id: id.into(),
                priority: Some(Some(PriorityLevel::High)),
                ..BulkWrite::default()
            };
            let c = m.cmds.clone();
            let writes = vec![high("a"), high("n")];
            spawn_local(async move {
                c.bulk_write(
                    &writes,
                    BulkWriteOptions::new(|n, _| format!("{n} changed")),
                )
                .await;
            });
            ticks().await;
            release(&m, gate, flush).await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert_eq!(m.fake.field("a", "priority"), "high");
            assert!(m.said.said_still_saving());
            // The capture landed as it was.
            assert_eq!(m.fake.field("n", "title"), "Call Ana");
        })
        .await;
}

#[tokio::test]
async fn a_bulk_check_off_still_waits_behind_the_capture_and_lands() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            spawn_local(async move {
                c.bulk_write(
                    &[status_write("n", StatusKey::Done)],
                    BulkWriteOptions::new(|n, _| format!("{n} done")),
                )
                .await;
            });
            ticks().await;
            assert_eq!(m.fake.0.status_calls.get(), 0);
            release(&m, gate, flush).await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert!(!m.said.said_still_saving());
            assert_eq!(m.fake.field("n", "status_category"), "done");
        })
        .await;
}

#[tokio::test]
async fn a_bulk_delete_leaves_the_saving_task_out_and_deletes_the_rest() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            spawn_local(async move {
                c.bulk_delete(&["a".to_string(), "n".to_string()]).await;
            });
            ticks().await;
            release(&m, gate, flush).await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert!(!m.fake.field("a", "deleted_at").is_empty());
            assert!(m.fake.field("n", "deleted_at").is_empty());
        })
        .await;
}

// ── bulk work never stops at the first refusal (tasks-ui.md) ──

#[tokio::test]
async fn one_bulk_change_saves_every_task_and_offers_undo_once() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a"), task("b", "b"), task("c", "c")]);
            let m = mount(&fake).await;
            let writes: Vec<BulkWrite> = ["a", "b", "c"]
                .iter()
                .map(|id| status_write(id, StatusKey::Done))
                .collect();
            let changed = m
                .cmds
                .bulk_write(
                    &writes,
                    BulkWriteOptions::new(|n, _| format!("Completed {n} tasks")),
                )
                .await;
            ticks().await;
            assert_eq!(changed.len(), 3);
            assert_eq!(m.said.undo_labels(), vec!["Completed 3 tasks"]);
            let undo = m.said.take_undo(0);
            undo().await;
            ticks().await;
            for id in ["a", "b", "c"] {
                assert_eq!(fake.field(id, "status_category"), "todo", "{id}");
            }
            assert_eq!(m.said.undos.borrow().len(), 1);
        })
        .await;
}
