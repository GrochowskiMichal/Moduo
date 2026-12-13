//! NT-12: the Undo the task and status commands offer (AC17), against a fake server and a real
//! store. The brief's own cases: "Undo restores only rows still in the changed state" and "Undo
//! raises no second Undo"; and the NT-10 carry-over: completing a repeating parent finishes no
//! subtasks (`status.ts` `finishOpenSubtasks`, call 87; TV-D12 resets them per cycle).
//!
//! The trap: an Undo reads the store when it runs, never the rows the command saw, so a change
//! made since (a teammate's, a later edit) wins; and an Undo is offered once.

use crate::support;

use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::change::TaskChange;
use serde_json::json;
use support::*;
use tokio::task::LocalSet;

fn family() -> Fake {
    Fake::new(vec![
        task("p", "Plan launch"),
        with(task("s1", "Draft"), json!({"parent_id": "p"})),
        with(task("s2", "Review"), json!({"parent_id": "p"})),
    ])
}

fn set(status: TaskStatus) -> TaskChange {
    TaskChange {
        status: Some(status),
        ..TaskChange::default()
    }
}

#[tokio::test]
async fn undo_restores_only_rows_still_in_the_changed_state() {
    LocalSet::new()
        .run_until(async {
            let fake = family();
            let m = mount(&fake).await;
            let parent = shown(&m, "p").unwrap();
            m.cmds.toggle_done(&parent).await;
            ticks().await;
            assert_eq!(m.said.undo_labels(), vec!["Done · also 2 subtasks"]);
            assert_eq!(fake.field("s1", "status_category"), "done");
            assert_eq!(fake.field("s2", "status_category"), "done");

            // Meanwhile s2 is reopened into In progress: a newer change Undo keeps.
            m.cmds.write_task("s2", &set(TaskStatus::InProgress)).await;
            ticks().await;
            assert_eq!(fake.field("s2", "status_category"), "in_progress");

            let undo = m.said.take_undo(0);
            undo().await;
            ticks().await;
            assert_eq!(fake.field("p", "status_category"), "todo");
            assert_eq!(fake.field("s1", "status_category"), "todo");
            assert_eq!(fake.field("s2", "status_category"), "in_progress");
        })
        .await;
}

#[tokio::test]
async fn undo_raises_no_second_undo() {
    LocalSet::new()
        .run_until(async {
            let fake = family();
            let m = mount(&fake).await;
            let parent = shown(&m, "p").unwrap();
            m.cmds.toggle_done(&parent).await;
            ticks().await;
            assert_eq!(m.said.undos.borrow().len(), 1);
            let undo = m.said.take_undo(0);
            undo().await;
            ticks().await;
            assert_eq!(fake.field("p", "status_category"), "todo");
            // Putting it back offers nothing to undo again.
            assert_eq!(m.said.undos.borrow().len(), 1);

            // Nor does a delete's Undo.
            m.cmds.delete_task("s1").await;
            ticks().await;
            assert_eq!(
                m.said.undo_labels().last().map(String::as_str),
                Some("Task deleted")
            );
            let count = m.said.undos.borrow().len();
            let undo = m.said.take_undo(count - 1);
            undo().await;
            ticks().await;
            assert!(fake.field("s1", "deleted_at").is_empty());
            assert_eq!(fake.field("s1", "parent_id"), "p");
            assert_eq!(m.said.undos.borrow().len(), count);
        })
        .await;
}

#[tokio::test]
async fn completing_a_repeating_parent_finishes_no_subtasks() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![
                with(
                    task("p", "Weekly review"),
                    json!({"recurrence": {"rrule": "FREQ=WEEKLY", "dtstart": "2026-10-19T09:00:00.000Z"}}),
                ),
                with(task("s1", "Inbox zero"), json!({"parent_id": "p"})),
            ]);
            let m = mount(&fake).await;
            m.cmds.mark_done("p").await;
            ticks().await;
            assert_eq!(fake.field("s1", "status_category"), "todo");
            assert!(!m.said.undo_labels().iter().any(|l| l.contains("subtask")));
        })
        .await;
}
