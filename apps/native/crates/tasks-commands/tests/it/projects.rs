//! NT-34 contract: closing a project, against a fake server and a real store. Ported one to one from
//! `apps/app/src/features/tasks/commands/projects.645-2.variant.test.ts` (all 3): Archive (or Done) with
//! "Move the open tasks" says Still saving when one of them is a capture still on its way, and
//! sends nothing; Archive with Keep still goes ahead.
//!
//! The trap: a project write never starts half-done. The moves would reach the server ahead of a
//! capture it doesn't have yet, be refused, and leave the archive called off half-way (MOD-732).

use crate::support;

use moduo_contracts::vocab::ProjectState;
use moduo_tasks_commands::CloseChoice;
use serde_json::json;
use support::*;
use tokio::task::{spawn_local, LocalSet};

async fn setup() -> (
    Mounted,
    futures_channel::oneshot::Sender<()>,
    tokio::task::JoinHandle<()>,
) {
    let fake = Fake::new(vec![with(task("a", "a"), json!({"bucket_id": "p1"}))]);
    let gate = fake.hold_first_create();
    let m = mount(&fake).await;
    // A task captured offline into p1 waits in the outbox; the flush is sending it now.
    let flush = flushing_capture(&m, with(task("n", "Call Ana"), json!({"bucket_id": "p1"}))).await;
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

fn project_calls(m: &Mounted) -> usize {
    m.fake
        .log()
        .iter()
        .filter(|l| l.starts_with("project "))
        .count()
}

#[tokio::test]
async fn archive_with_move_says_still_saving_and_sends_nothing() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = setup().await;
            let c = m.cmds.clone();
            spawn_local(
                async move { c.archive_bucket("p1", CloseChoice::Move("p2".into())).await },
            );
            ticks().await;
            release(&m, gate, flush).await;
            assert!(m.said.said_still_saving());
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert_eq!(m.fake.0.op_update_calls.get(), 0);
            assert_eq!(project_calls(&m), 0);
            let p1 = m.fake.0.tables.borrow()[&moduo_tasks_store::reads::SyncTable::Buckets]
                .iter()
                .find(|b| b["id"] == "p1")
                .cloned()
                .unwrap();
            assert!(p1.get("archived_at").is_none_or(|v| v.is_null()));
            assert!(m.fake.tasks().iter().all(|t| t["bucket_id"] != "p2"));
        })
        .await;
}

#[tokio::test]
async fn done_with_move_says_still_saving_and_sends_nothing() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = setup().await;
            let c = m.cmds.clone();
            spawn_local(async move {
                c.set_project_state("p1", ProjectState::Done, CloseChoice::Move("p2".into()))
                    .await
            });
            ticks().await;
            release(&m, gate, flush).await;
            assert!(m.said.said_still_saving());
            assert_eq!(m.fake.0.op_update_calls.get(), 0);
            assert_eq!(project_calls(&m), 0);
        })
        .await;
}

#[tokio::test]
async fn archive_with_keep_still_goes_ahead() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = setup().await;
            let c = m.cmds.clone();
            spawn_local(async move { c.archive_bucket("p1", CloseChoice::Keep).await });
            ticks().await;
            release(&m, gate, flush).await;
            assert!(!m.said.said_still_saving());
            let p1 = m.fake.0.tables.borrow()[&moduo_tasks_store::reads::SyncTable::Buckets]
                .iter()
                .find(|b| b["id"] == "p1")
                .cloned()
                .unwrap();
            assert!(p1["archived_at"].is_string(), "{p1}");
        })
        .await;
}
