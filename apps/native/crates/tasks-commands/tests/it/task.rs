//! NT-12: the task commands, against a fake server and a real store. Ported one to one from
//! `apps/app/src/features/tasks/commands/`: `task.509-2.test.ts` (4),
//! `task-commands.capture-saving.test.ts` (6), `task-move.733.test.ts` (4),
//! `task-reorder.509-2.test.ts` (2) and `task.822-1.variant.test.ts` (1).
//!
//! Not ported (each comes with its own block's commands, "Not in this block"):
//!   - capture-saving's rows for Focus (`addToQueue`, `focusOnTask`), tags (`toggleTaskTag`,
//!     `createTagForTask`, `bulkTag`), a reminder, a work session and Waiting on, in both its
//!     `it.each` tables: the subtask, parent and blocker rows are ported;
//!   - capture-saving's "a selection's tag still tags the saved tasks…" (`bulkTag`) and "a task
//!     that is saved isn't held back" (`addToQueue`, `addReminder`);
//!   - task-move.733's "a bulk Move says Still saving…" (`bulkWrite`);
//!   - task-reorder.509-2's "a selection's Done" row (`bulkWrite`): its other two rows are ported.
//!
//! Where the TS fires a command and waits 20 ms, a command here is spawned and the test yields:
//! nothing runs on its own. A toast is a call on the `Notifier` (the recorder), not `sonner`.
//!
//! The trap: a live write never jumps a task's capture or check-off still waiting in the outbox.
//! It says "Still saving" (only a lone status change queues behind it).

use crate::support;

use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::{OutboxEntry, StatusInput};
use serde_json::json;
use support::*;
use tokio::task::{spawn_local, LocalSet};

fn local() -> LocalSet {
    LocalSet::new()
}

fn title(t: &str) -> TaskChange {
    TaskChange {
        title: Some(t.into()),
        ..TaskChange::default()
    }
}

fn done() -> TaskChange {
    TaskChange {
        status: Some(TaskStatus::Done),
        ..TaskChange::default()
    }
}

fn drop_at(id: &str, position: &str) -> BulkWrite {
    BulkWrite {
        task_id: id.into(),
        position: Some(position.into()),
        ..BulkWrite::default()
    }
}

// ── task.509-2.test.ts: a live write never jumps a waiting capture ─────────

async fn mount_with_flushing_capture() -> (
    Mounted,
    futures_channel::oneshot::Sender<()>,
    tokio::task::JoinHandle<()>,
) {
    let fake = Fake::new(vec![task("a", "a")]);
    let gate = fake.hold_first_create();
    let m = mount(&fake).await;
    let flush = flushing_capture(&m, task("n", "Call Ana")).await;
    assert_eq!(fake.log(), Vec::<String>::new());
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
async fn renaming_a_task_whose_capture_is_still_flushing_never_reaches_the_server_ahead_of_it() {
    local()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            spawn_local(async move {
                c.write_task("n", &title("Call Ana about the lease")).await;
            });
            ticks().await;
            release(&m, gate, flush).await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            let held = m
                .said
                .errors()
                .iter()
                .any(|e| e.starts_with("Still saving"));
            assert!(held || m.fake.field("n", "title") == "Call Ana about the lease");
        })
        .await;
}

#[tokio::test]
async fn deleting_a_task_whose_capture_is_still_flushing_doesnt_leave_it_on_the_server() {
    local()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            spawn_local(async move { c.delete_task("n").await });
            ticks().await;
            release(&m, gate, flush).await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            let held = m
                .said
                .errors()
                .iter()
                .any(|e| e.starts_with("Still saving"));
            assert!(held || !m.fake.field("n", "deleted_at").is_empty());
        })
        .await;
}

#[tokio::test]
async fn moving_a_task_whose_capture_is_still_flushing_says_so_and_sends_nothing_ahead_of_it() {
    local()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            let moved = spawn_local(async move { c.drop_task(&drop_at("n", "z"), "Moved").await });
            ticks().await;
            release(&m, gate, flush).await;
            let moved = moved.await.unwrap();
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert_eq!(m.fake.0.update_calls.get(), 0);
            assert!(m
                .said
                .errors()
                .iter()
                .any(|e| e.starts_with("Still saving")));
            assert!(!moved);
        })
        .await;
}

#[tokio::test]
async fn a_check_off_of_a_task_whose_capture_is_still_flushing_still_waits_behind_it_and_lands() {
    local()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            spawn_local(async move {
                c.write_task("n", &done()).await;
            });
            ticks().await;
            // Not sent ahead of the capture, and not refused with "Still saving".
            assert_eq!(m.fake.0.status_calls.get(), 0);
            release(&m, gate, flush).await;
            assert_eq!(m.said.errors(), Vec::<String>::new());
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert_eq!(m.fake.field("n", "status_category"), "done");
            assert_eq!(m.fake.field("n", "title"), "Call Ana");
        })
        .await;
}

// ── task-commands.capture-saving.test.ts ───────────────────────────────────

/// The rows of the TS table this block's commands cover.
const ROWS: [&str; 4] = [
    "another task moved under it",
    "it blocks another task",
    "another task blocks it",
    "it moved under another task",
];

async fn run_row(c: Commands, row: &str) {
    match row {
        "another task moved under it" => c.set_task_parent("a", Some("n")).await,
        "it blocks another task" => c.add_blocker("a", "n").await,
        "another task blocks it" => c.add_blocker("n", "a").await,
        "it moved under another task" => c.set_task_parent("n", Some("a")).await,
        _ => unreachable!(),
    }
}

#[tokio::test]
async fn a_task_command_waits_for_the_tasks_capture_still_saving() {
    for row in ROWS {
        local()
            .run_until(async {
                let (m, gate, flush) = mount_with_flushing_capture().await;
                let c = m.cmds.clone();
                spawn_local(async move { run_row(c, row).await });
                ticks().await;
                release(&m, gate, flush).await;
                assert_eq!(m.fake.refusals(), Vec::<String>::new(), "{row}");
                assert!(m.said.said_still_saving(), "{row} says Still saving");
                // The capture itself landed as it was.
                assert_eq!(m.fake.field("n", "title"), "Call Ana", "{row}");
            })
            .await;
    }
}

#[tokio::test]
async fn online_a_subtask_under_a_capture_being_sent_goes_after_it_and_lands_under_it() {
    local()
        .run_until(async {
            let (m, gate, flush) = mount_with_flushing_capture().await;
            let c = m.cmds.clone();
            spawn_local(async move { c.add_subtask("n", "Bring the keys").await });
            ticks().await;
            release(&m, gate, flush).await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert!(!m.said.said_still_saving());
            let sub = m
                .fake
                .tasks()
                .into_iter()
                .find(|t| t["title"] == "Bring the keys");
            assert_eq!(sub.map(|t| t["parent_id"].clone()), Some(json!("n")));
            assert_eq!(m.fake.field("n", "title"), "Call Ana");
        })
        .await;
}

#[tokio::test]
async fn offline_a_subtask_under_a_task_captured_offline_waits_on_the_device_and_syncs_in_order() {
    local()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let gate = fake.hold_first_create();
            let m = mount(&fake).await;
            m.store.went_offline();
            m.store
                .enqueue(OutboxEntry::create("op-cap", task("n", "Call Ana")));
            ticks().await;
            m.said.clear();
            m.cmds.add_subtask("n", "Bring the keys").await;
            ticks().await;
            assert!(!m.said.said_still_saving());
            let titles: Vec<String> = m
                .store
                .outbox()
                .iter()
                .map(|e| match e {
                    OutboxEntry::Create { task, .. } => {
                        task["title"].as_str().unwrap_or("").to_string()
                    }
                    OutboxEntry::Status { .. } => "status".into(),
                })
                .collect();
            assert_eq!(titles, vec!["Call Ana", "Bring the keys"]);
            // Shown at once, under its parent.
            let shown = m
                .store
                .snapshot()
                .tasks
                .iter()
                .find(|t| t.title == "Bring the keys")
                .cloned();
            assert_eq!(
                shown.and_then(|t| t.parent_id.clone()),
                Some("n".to_string())
            );
            let _ = gate.send(());
            m.store.sync_now().await;
            m.store.flush().await;
            ticks().await;
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            let sub = m
                .fake
                .tasks()
                .into_iter()
                .find(|t| t["title"] == "Bring the keys");
            assert_eq!(sub.map(|t| t["parent_id"].clone()), Some(json!("n")));
            assert!(m.store.waiting_entries().is_empty());
        })
        .await;
}

#[tokio::test]
async fn offline_a_task_command_on_a_task_captured_offline_says_offline_as_any_edit_does() {
    for row in ROWS {
        local()
            .run_until(async {
                let fake = Fake::new(vec![task("a", "a")]);
                let m = mount(&fake).await;
                m.store.went_offline();
                m.store
                    .enqueue(OutboxEntry::create("op-cap", task("n", "Call Ana")));
                ticks().await;
                m.said.clear();
                run_row(m.cmds.clone(), row).await;
                ticks().await;
                assert_eq!(m.fake.refusals(), Vec::<String>::new(), "{row}");
                assert!(!m.said.said_still_saving(), "{row}");
                assert!(m.said.said_offline(), "{row} says Offline");
            })
            .await;
    }
}

// ── task-move.733.test.ts: Move while a subtask's capture is still saving ──

async fn setup_733() -> (
    Mounted,
    futures_channel::oneshot::Sender<()>,
    tokio::task::JoinHandle<()>,
) {
    let fake = Fake::new(vec![task("a", "a")]);
    // The subtask's create checks its parent; hold it like a capture.
    let gate = fake.hold_first_create();
    let m = mount(&fake).await;
    let flush = flushing_capture(&m, with(task("s", "s"), json!({"parent_id": "a"}))).await;
    m.said.clear();
    (m, gate, flush)
}

async fn land_and_check(
    m: &Mounted,
    gate: futures_channel::oneshot::Sender<()>,
    flush: tokio::task::JoinHandle<()>,
) {
    release(m, gate, flush).await;
    assert_eq!(m.fake.0.op_update_calls.get(), 0);
    assert_eq!(
        m.fake.field("s", "bucket_id"),
        m.fake.field("a", "bucket_id")
    );
    assert_eq!(m.fake.field("a", "bucket_id"), "p1");
}

fn to_p2() -> TaskChange {
    TaskChange {
        bucket_id: Some("p2".into()),
        ..TaskChange::default()
    }
}

#[tokio::test]
async fn a_single_move_says_still_saving_and_sends_nothing() {
    local()
        .run_until(async {
            let (m, gate, flush) = setup_733().await;
            m.cmds.patch_task("a", &to_p2()).await;
            ticks().await;
            assert!(m.said.said_still_saving());
            land_and_check(&m, gate, flush).await;
        })
        .await;
}

#[tokio::test]
async fn a_drop_into_another_project_says_still_saving_and_sends_nothing() {
    local()
        .run_until(async {
            let (m, gate, flush) = setup_733().await;
            let write = BulkWrite {
                task_id: "a".into(),
                bucket_id: Some("p2".into()),
                ..BulkWrite::default()
            };
            let saved = m.cmds.drop_task(&write, "Moved").await;
            assert!(!saved);
            assert!(m.said.said_still_saving());
            land_and_check(&m, gate, flush).await;
        })
        .await;
}

#[tokio::test]
async fn a_move_with_every_subtask_saved_still_goes_ahead_and_carries_them() {
    local()
        .run_until(async {
            let (m, gate, flush) = setup_733().await;
            release(&m, gate, flush).await;
            m.said.clear();
            m.cmds.patch_task("a", &to_p2()).await;
            ticks().await;
            assert!(!m.said.said_still_saving());
            assert_eq!(m.fake.field("a", "bucket_id"), "p2");
            assert_eq!(m.fake.field("s", "bucket_id"), "p2");
        })
        .await;
}

// ── task-reorder.509-2.test.ts: a reorder never jumps the card's drop ──────

fn card() -> Fake {
    Fake::new(vec![with(task("a", "a"), json!({"position": "a0"}))])
}

fn old_check_off() -> OutboxEntry {
    OutboxEntry::status(
        "op-old",
        "a",
        "done",
        json!({"status": "done", "status_category": "done"}),
    )
}

fn into_in_progress_at_m() -> BulkWrite {
    BulkWrite {
        task_id: "a".into(),
        status: Some(StatusKey::InProgress),
        position: Some("m".into()),
        ..BulkWrite::default()
    }
}

#[tokio::test]
async fn a_reorder_made_while_the_cards_drop_into_in_progress_waits_its_turn_keeps_its_new_place() {
    local()
        .run_until(async {
            let fake = card();
            let gate = fake.hold_first_status();
            let m = mount(&fake).await;
            // An older check-off made offline waits in the outbox; the flush is sending it now.
            m.store.enqueue(old_check_off());
            let flush = spawn_flush(&m.store);
            ticks().await;
            assert!(m.store.has_outbox_entries("a"));

            // The person drags the card into In progress at "m": it waits its turn.
            let c = m.cmds.clone();
            let first =
                spawn_local(async move { c.drop_task(&into_in_progress_at_m(), "Moved").await });
            ticks().await;
            // Then reorders it inside In progress, to "z" (no status change).
            let c = m.cmds.clone();
            let second = spawn_local(async move { c.drop_task(&drop_at("a", "z"), "Moved").await });
            ticks().await;
            // Both show at once, while nothing of either drop has gone out ahead of the check-off.
            let a = shown(&m, "a").unwrap();
            assert_eq!(a.status_category, Some(TaskStatusCategory::InProgress));
            assert_eq!(a.position, "z");
            assert_eq!(fake.log(), Vec::<String>::new());

            let _ = gate.send(());
            let saved = [first.await.unwrap(), second.await.unwrap()];
            let _ = flush.await;
            ticks().await;

            assert_eq!(saved, [true, true]);
            assert_eq!(fake.field("a", "status_category"), "in_progress");
            // In the order they were made: the newer place is the one that stays.
            assert_eq!(
                fake.log(),
                vec![
                    "status done",
                    "status in_progress @m",
                    r#"update {"position":"z"}"#
                ]
            );
            assert_eq!(fake.field("a", "position"), "z");
            assert_eq!(shown(&m, "a").unwrap().position, "z");
        })
        .await;
}

#[tokio::test]
async fn a_check_off_made_while_the_cards_drop_waits_its_turn_lands_after_the_drop() {
    for way in [
        "the list's check-off",
        "a check-off from Home or a reference card",
    ] {
        local()
            .run_until(async {
                let fake = card();
                let gate = fake.hold_first_status();
                let m = mount(&fake).await;
                m.store.enqueue(old_check_off());
                let flush = spawn_flush(&m.store);
                ticks().await;
                let c = m.cmds.clone();
                let drop =
                    spawn_local(
                        async move { c.drop_task(&into_in_progress_at_m(), "Moved").await },
                    );
                ticks().await;
                if way == "the list's check-off" {
                    let c = m.cmds.clone();
                    spawn_local(async move {
                        c.write_task("a", &done()).await;
                    });
                } else {
                    let store = m.store.clone();
                    spawn_local(async move {
                        let _ = store
                            .send_status(StatusInput::new(
                                "a",
                                "done",
                                json!({"status": "done", "status_category": "done"}),
                            ))
                            .await;
                    });
                }
                ticks().await;
                assert_eq!(
                    shown(&m, "a").unwrap().status_category,
                    Some(TaskStatusCategory::Done),
                    "{way}"
                );

                let _ = gate.send(());
                let _ = drop.await;
                let _ = flush.await;
                m.store.flush().await;
                ticks().await;

                // In the order they were made: the check-off is the last word.
                assert_eq!(
                    fake.log(),
                    vec!["status done", "status in_progress @m", "status done"],
                    "{way}"
                );
                assert_eq!(fake.field("a", "status_category"), "done", "{way}");
                assert_eq!(
                    shown(&m, "a").unwrap().status_category,
                    Some(TaskStatusCategory::Done),
                    "{way}"
                );
            })
            .await;
    }
}

// ── task.822-1.variant.test.ts ─────────────────────────────────────────────

#[tokio::test]
async fn reopening_and_renaming_a_task_in_one_edit_while_its_check_off_still_flushes_leaves_it_to_do(
) {
    local()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Call Ana")]);
            let gate = fake.hold_first_status();
            let m = mount(&fake).await;
            // A check-off made offline waits in the outbox; back online, the flush is sending it now.
            m.store.enqueue(OutboxEntry::status(
                "op-done",
                "a",
                "done",
                json!({"status_category": "done"}),
            ));
            let flush = spawn_flush(&m.store);
            ticks().await;
            assert!(m.store.has_outbox_entries("a"));
            assert_eq!(fake.0.status_calls.get(), 1);
            m.said.clear();
            // Newer: in the panel the person reopens it and retitles it in one save.
            let c = m.cmds.clone();
            spawn_local(async move {
                let change = TaskChange {
                    status: Some(TaskStatus::Todo),
                    title: Some("Call Ana about the lease".into()),
                    ..TaskChange::default()
                };
                c.write_task("a", &change).await;
            });
            ticks().await;
            let _ = gate.send(());
            let _ = flush.await;
            ticks().await;
            let held = m
                .said
                .errors()
                .iter()
                .any(|e| e.starts_with("Still saving"));
            // Either the newer edit was held back, or it landed after the check-off and wins.
            if held {
                return;
            }
            assert_eq!(fake.field("a", "title"), "Call Ana about the lease");
            assert_eq!(fake.field("a", "status_category"), "todo");
        })
        .await;
}
