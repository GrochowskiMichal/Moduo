//! NT-12 review: the validator's findings on the task and status commands, each as a test.
//!
//! The traps: an assignment never runs after its edit failed, a lone status change takes the task
//! out of the queues shown at once, every Undo compares the exact `key|statusId`, and delete's
//! Undo runs every step.

use crate::support;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_commands::undo_write;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, StatusInput};
use serde_json::{json, Value};
use support::*;
use tokio::task::{spawn_local, LocalSet};

/// After every stamp of the fake server's.
const LATER: &str = "2026-10-20T11:00:00.000000+00:00";
/// After the rows were read, before the fake server's own stamps.
const EARLIER: &str = "2026-10-20T08:30:00.000000+00:00";

fn status(s: TaskStatus) -> TaskChange {
    TaskChange {
        status: Some(s),
        ..TaskChange::default()
    }
}

fn queue_row(id: &str, task_id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "user_id": ME, "task_id": task_id, "position": "a",
        "queued_at": OLD, "updated_at": OLD,
    })
}

/// A teammate's change: on the server, and live in the copy.
fn teammate(m: &Mounted, id: &str, over: Value) {
    teammate_at(m, id, over, LATER);
}

fn teammate_at(m: &Mounted, id: &str, over: Value, stamp: &str) {
    let over = with(over, json!({ "updated_at": stamp }));
    let mut tables = m.fake.0.tables.borrow_mut();
    let rows = tables.get_mut(&SyncTable::Tasks).unwrap();
    let row = rows.iter_mut().find(|r| r["id"] == id).unwrap();
    *row = with(row.clone(), over);
    let next = row.clone();
    drop(tables);
    m.store
        .apply_live(SyncTable::Tasks, LiveChange::Upsert(next));
}

fn last_undo(m: &Mounted) -> moduo_tasks_commands::Undo {
    let n = m.said.undos.borrow().len();
    m.said.take_undo(n - 1)
}

fn offline_toasts(m: &Mounted) -> usize {
    m.said
        .toasts
        .borrow()
        .iter()
        .filter(|t| t.title == "Offline")
        .count()
}

fn queued(m: &Mounted, task_id: &str) -> bool {
    m.store
        .snapshot()
        .queue
        .iter()
        .any(|e| e.task_id == task_id)
}

// ── MAJOR 1: an edit with an assignment ────────────────────────────────────

#[tokio::test]
async fn an_assignment_doesnt_run_after_its_edit_failed_and_offline_is_said_once() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            m.said.clear();
            fake.0.offline.set(true);
            let change = TaskChange {
                title: Some("Renamed".into()),
                assignee_id: Some(Some("u2".into())),
                ..TaskChange::default()
            };
            m.cmds.write_task("a", &change).await;
            ticks().await;
            assert_eq!(offline_toasts(&m), 1);
            assert_eq!(fake.field("a", "assignee_id"), ME);
        })
        .await;
}

#[tokio::test]
async fn outside_the_inbox_an_assigned_check_off_goes_by_the_status_op() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            let change = TaskChange {
                status: Some(TaskStatus::Done),
                assignee_id: Some(Some("u2".into())),
                ..TaskChange::default()
            };
            m.cmds.write_task("a", &change).await;
            ticks().await;
            assert_eq!(fake.0.status_calls.get(), 1);
            assert!(fake.log().iter().any(|l| l == "status done"));
            assert_eq!(fake.field("a", "status_category"), "done");
            assert_eq!(fake.field("a", "assignee_id"), "u2");
        })
        .await;
}

// ── MAJOR 2: a lone status change ──────────────────────────────────────────

#[tokio::test]
async fn a_checked_off_task_leaves_the_queue_shown_at_once() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            m.store
                .apply_live(SyncTable::Queue, LiveChange::Upsert(queue_row("q1", "a")));
            assert!(queued(&m, "a"));
            m.cmds.write_task("a", &status(TaskStatus::Done)).await;
            ticks().await;
            assert_eq!(fake.field("a", "status_category"), "done");
            assert!(!queued(&m, "a"));
        })
        .await;
}

#[tokio::test]
async fn a_status_change_keeps_its_place() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            let mut input =
                StatusInput::new("a", "done", json!({"status": "done", "position": "m"}));
            input.position = Some("m".into());
            m.store.send_status(input).await.unwrap();
            ticks().await;
            assert!(fake.log().iter().any(|l| l == "status done @m"));
            assert_eq!(shown(&m, "a").unwrap().position, "m");
        })
        .await;
}

// ── MAJOR 3: the drop's Undo compares the exact status ─────────────────────

fn at(status: TaskStatusCategory, status_id: Option<&str>) -> Task {
    let mut t =
        moduo_contracts::task_rows::task_row_to_model(&task("a", "a"), &jiff::tz::TimeZone::UTC)
            .unwrap();
    t.status_category = Some(status);
    t.status = status.legacy_status();
    t.status_id = status_id.map(String::from);
    t
}

#[test]
fn undo_write_keeps_a_newer_move_to_another_status_of_the_same_category() {
    let write = BulkWrite {
        task_id: "a".into(),
        status: Some(StatusKey::Done),
        status_id: Some("d1".into()),
        ..BulkWrite::default()
    };
    let before = at(TaskStatusCategory::Todo, Some("t1"));
    let after = at(TaskStatusCategory::Done, Some("d1"));
    let current = at(TaskStatusCategory::Done, Some("d2"));
    let undo = undo_write(&write, &before, &after, &current);
    assert_eq!(undo.write, None);
    assert_eq!(undo.kept, vec!["status"]);

    // Untouched since: the status goes back, by id.
    let undo = undo_write(&write, &before, &after, &after);
    let back = undo.write.unwrap();
    assert_eq!(back.status, Some(StatusKey::Todo));
    assert_eq!(back.status_id.as_deref(), Some("t1"));
    assert!(undo.kept.is_empty());
}

#[tokio::test]
async fn a_drops_undo_keeps_a_teammates_move_to_another_done_status_and_says_so() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Ship")]);
            let m = mount(&fake).await;
            let write = BulkWrite {
                task_id: "a".into(),
                status: Some(StatusKey::Done),
                ..BulkWrite::default()
            };
            assert!(m.cmds.drop_task(&write, "Moved").await);
            ticks().await;
            teammate(
                &m,
                "a",
                json!({"status_id": "d2", "status_category": "done", "status": "done"}),
            );
            ticks().await;
            let undo = last_undo(&m);
            m.said.clear();
            undo().await;
            ticks().await;
            assert_eq!(fake.field("a", "status_id"), "d2");
            assert_eq!(fake.field("a", "status_category"), "done");
            assert!(m
                .said
                .toasts
                .borrow()
                .iter()
                .any(|t| t.title.starts_with("Undo kept a newer change")));
        })
        .await;
}

// ── The status Undo compares the exact status ──────────────────────────────

#[tokio::test]
async fn the_check_offs_undo_keeps_a_teammates_move_to_another_done_status() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![
                task("p", "Plan"),
                with(task("s1", "Draft"), json!({"parent_id": "p"})),
            ]);
            let m = mount(&fake).await;
            let parent = shown(&m, "p").unwrap();
            m.cmds.toggle_done(&parent).await;
            ticks().await;
            assert_eq!(m.said.undo_labels(), vec!["Done · also 1 subtask"]);
            let moved = json!({"status_id": "d2", "status_category": "done", "status": "done"});
            teammate(&m, "s1", moved.clone());
            teammate(&m, "p", moved);
            ticks().await;
            let undo = m.said.take_undo(0);
            undo().await;
            ticks().await;
            assert_eq!(fake.field("s1", "status_id"), "d2");
            assert_eq!(fake.field("s1", "status_category"), "done");
            assert_eq!(fake.field("p", "status_id"), "d2");
            assert_eq!(fake.field("p", "status_category"), "done");
        })
        .await;
}

// ── MINORs ─────────────────────────────────────────────────────────────────

#[tokio::test]
async fn a_deleted_task_leaves_the_queue_shown() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            m.store
                .apply_live(SyncTable::Queue, LiveChange::Upsert(queue_row("q1", "a")));
            assert!(queued(&m, "a"));
            m.cmds.delete_task("a").await;
            ticks().await;
            assert!(!queued(&m, "a"));
        })
        .await;
}

#[tokio::test]
async fn delete_keeps_a_subtasks_newer_edit_made_while_it_was_on_its_way() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![
                task("p", "Plan"),
                with(task("s1", "Draft"), json!({"parent_id": "p"})),
            ]);
            let m = mount(&fake).await;
            let c = m.cmds.clone();
            let deleting = spawn_local(async move { c.delete_task("p").await });
            tokio::task::yield_now().await;
            teammate_at(&m, "s1", json!({"title": "Draft v2"}), EARLIER);
            deleting.await.unwrap();
            ticks().await;
            let s1 = shown(&m, "s1").unwrap();
            assert_eq!(s1.title, "Draft v2");
            assert_eq!(s1.parent_id, None);
        })
        .await;
}

#[tokio::test]
async fn deletes_undo_runs_every_step_and_says_a_failure_once() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![
                task("p", "Plan"),
                with(task("s1", "Draft"), json!({"parent_id": "p"})),
                with(task("s2", "Review"), json!({"parent_id": "p"})),
            ]);
            let m = mount(&fake).await;
            m.cmds.delete_task("p").await;
            ticks().await;
            // s1 is gone from the server meanwhile: its step fails, s2's still runs.
            fake.0
                .tables
                .borrow_mut()
                .get_mut(&SyncTable::Tasks)
                .unwrap()
                .retain(|r| r["id"] != "s1");
            let undo = last_undo(&m);
            m.said.clear();
            undo().await;
            ticks().await;
            assert!(fake.field("p", "deleted_at").is_empty());
            assert_eq!(fake.field("s2", "parent_id"), "p");
            assert_eq!(m.said.errors(), vec!["Couldn't restore the task."]);
        })
        .await;
}

#[tokio::test]
async fn toggle_done_decides_from_the_stores_row_not_the_callers() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            let stale = shown(&m, "a").unwrap();
            m.cmds.mark_done("a").await;
            ticks().await;
            assert_eq!(fake.field("a", "status_category"), "done");
            m.cmds.toggle_done(&stale).await;
            ticks().await;
            assert_eq!(fake.field("a", "status_category"), "todo");
        })
        .await;
}
