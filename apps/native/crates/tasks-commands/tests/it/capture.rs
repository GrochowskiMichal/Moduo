//! NT-27: a capture's create. A capture lands in the place's project, mine; a capture into the queue
//! is created and queued; offline, a capture shows at once and waits on the device (the create cases
//! `task-commands.capture-saving.test.ts` keeps for a subtask are ported in `task.rs`).

use crate::support;

use moduo_tasks_commands::NewTaskInput;
use moduo_tasks_store::store::OutboxEntry;
use support::*;
use tokio::task::LocalSet;

fn local() -> LocalSet {
    LocalSet::new()
}

#[tokio::test]
async fn a_capture_lands_in_the_places_project_assigned_to_me() {
    local()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            let saved = m
                .cmds
                .create_task(NewTaskInput {
                    bucket_id: "b2".into(),
                    title: "Call Ana".into(),
                    parent_id: None,
                })
                .await
                .expect("created");
            assert_eq!(saved.bucket_id, "b2");
            assert_eq!(saved.assignee_id.as_deref(), Some(ME));
            assert!(fake.tasks().iter().any(|t| t["title"] == "Call Ana"));
        })
        .await;
}

#[tokio::test]
async fn a_queued_capture_is_created() {
    local()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            let saved = m
                .cmds
                .create_queued_task(NewTaskInput {
                    bucket_id: "b1".into(),
                    title: "Next up".into(),
                    parent_id: None,
                })
                .await;
            assert!(saved.is_some());
            assert!(fake.tasks().iter().any(|t| t["title"] == "Next up"));
        })
        .await;
}

#[tokio::test]
async fn a_task_added_offline_shows_at_once_and_waits_to_sync() {
    local()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "a")]);
            let m = mount(&fake).await;
            m.store.went_offline();
            let _ = m
                .cmds
                .create_task(NewTaskInput { bucket_id: "b1".into(), title: "On the train".into(), parent_id: None })
                .await;
            ticks().await;
            assert!(m.store.snapshot().tasks.iter().any(|t| t.title == "On the train"), "shown at once");
            assert!(
                m.store.outbox().iter().any(|e| matches!(e, OutboxEntry::Create { task, .. } if task["title"] == "On the train")),
                "waiting on the device"
            );
            assert!(!fake.tasks().iter().any(|t| t["title"] == "On the train"), "not sent offline");
        })
        .await;
}
