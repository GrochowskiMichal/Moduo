//! HV-15 variant of benchmarks/escapes/822-1-queue-bypass, against a fake server and a real store.
//! Ported one to one from `apps/app/src/features/tasks/commands/time.822-1.variant.test.ts` (both):
//! a typed total or "Add time…" on a task whose capture still waits in the outbox says Still saving
//! and sends nothing ahead of it.
//!
//! The trap: sent, the time write reaches a server without the task, comes back "gone", and the
//! time silently goes back (fixed in MOD-725: the time commands check `still_saving`).

mod support;

use support::*;
use tokio::task::{spawn_local, LocalSet};

async fn setup() -> (
    Mounted,
    futures_channel::oneshot::Sender<()>,
    tokio::task::JoinHandle<()>,
) {
    let fake = Fake::new(vec![task("a", "a")]);
    let gate = fake.hold_first_create();
    let m = mount(&fake).await;
    // A task captured offline waits in the outbox; back online, the flush is sending it now.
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
async fn typing_a_total_on_a_task_whose_capture_is_still_flushing_says_still_saving() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = setup().await;
            let c = m.cmds.clone();
            spawn_local(async move { c.set_time_spent("n", 1800).await });
            ticks().await;
            release(&m, gate, flush).await;
            assert_eq!(m.fake.field("n", "title"), "Call Ana");
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert!(m.said.said_still_saving());
        })
        .await;
}

#[tokio::test]
async fn add_time_on_a_task_whose_capture_is_still_flushing_says_still_saving() {
    LocalSet::new()
        .run_until(async {
            let (m, gate, flush) = setup().await;
            let c = m.cmds.clone();
            let ok = spawn_local(async move { c.add_time("n", 1800, "2026-10-20", None).await });
            ticks().await;
            release(&m, gate, flush).await;
            assert!(!ok.await.unwrap());
            assert_eq!(m.fake.refusals(), Vec::<String>::new());
            assert!(m.said.said_still_saving());
        })
        .await;
}
