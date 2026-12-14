//! NT-8: status writes in order, ported one to one from `apps/app/src/lib/sync/store.order.test.ts`
//! (6): a task's status writes land in the order they were made (MOD-587), one still on its way
//! when the session ends is kept for the person (MOD-569), and a copy that can't be read at
//! sign-out is never cut down as if nothing waited in it (HV-12).
//!
//! `workspaceStore`, `attachSyncUser` and `wipeSyncCopies` are `People` (the registry and its
//! person lifecycle). The HV-12 case's failing disk is a `CopyStore` whose cut fails (the TS
//! swaps `cache.update` for one that throws).
//!
//! The trap: the server applies a task's status ops in the order they arrive, so a newer one never
//! leaves while an older one is on its way, in this store or the one before it.

use crate::support;

use std::collections::HashSet;
use std::rc::Rc;

use moduo_sync_kernel::registry::{CopyStore, LifecycleOptions, PersonLifecycle};
use moduo_tasks_store::device_copy::{CopyError, DeviceCopies, OutboxRow};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{OutboxEntry, Sent, StatusInput};
use serde_json::json;
use support::*;
use tokio::task::{spawn_local, LocalSet};

async fn ticks(n: usize) {
    for _ in 0..n {
        tokio::task::yield_now().await;
    }
}

fn check(status: &str) -> StatusInput {
    StatusInput::new(
        "a",
        status,
        json!({"status": status, "status_category": status}),
    )
}

fn server_with_a() -> Fake {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    server
}

// ── status writes in order (MOD-587, MOD-569) ───────────────────────────────

#[tokio::test]
async fn mod_587_a_second_check_off_waits_for_a_live_one_still_on_its_way() {
    LocalSet::new()
        .run_until(async {
            let server = server_with_a();
            let (_dir, copies) = copies();
            let (store, _hold) = make_store(&server, &copies);
            settled(&store).await;
            let mut held = server.hold_next_status();

            let first = spawn_local({
                let store = store.clone();
                async move { store.send_status(check("done")).await }
            });
            ticks(5).await;
            // Changed again before the first answer: it waits, and shows at once.
            assert_eq!(store.send_status(check("todo")).await, Ok(Sent::Queued));
            assert_eq!(category_of(&store, "a").as_deref(), Some("todo"));
            ticks(5).await;
            assert!(server.status_calls().is_empty());

            held.let_through();
            assert_eq!(first.await.unwrap(), Ok(Sent::Saved));
            settled(&store).await;
            assert_eq!(server.statuses(), ["done", "todo"]);
            assert_eq!(store.snapshot().pending, 0);
        })
        .await;
}

#[tokio::test]
async fn mod_587_a_live_check_off_that_fails_on_the_network_goes_back_in_front_of_the_newer_one() {
    LocalSet::new()
        .run_until(async {
            let server = server_with_a();
            let (_dir, copies) = copies();
            let (store, _hold) = make_store(&server, &copies);
            settled(&store).await;
            let mut held = server.hold_next_status();

            let first = spawn_local({
                let store = store.clone();
                async move { store.send_status(check("done")).await }
            });
            ticks(5).await;
            let _ = store.send_status(check("todo")).await;
            held.fail();
            assert_eq!(first.await.unwrap(), Ok(Sent::Queued));
            assert_eq!(waiting_kinds(&store), ["done", "todo"]);
            // The newer one stays on show while both wait.
            assert_eq!(category_of(&store, "a").as_deref(), Some("todo"));

            store.sync_now().await;
            store.flush().await;
            settled(&store).await;
            assert_eq!(server.statuses(), ["done", "todo"]);
            assert_eq!(
                server.field(SyncTable::Tasks, "a", "status").as_deref(),
                Some("todo")
            );
        })
        .await;
}

#[tokio::test]
async fn mod_569_a_check_off_on_its_way_at_sign_out_that_then_fails_is_kept_and_sent_when_theyre_back(
) {
    LocalSet::new()
        .run_until(async {
            let server = server_with_a();
            let (_dir, copies) = copies();
            let people = People::new(&server, &copies);
            let store = people.store(ME, WS);
            let hold = store.acquire();
            settled(&store).await;
            let mut held = server.hold_next_status();
            let sent = spawn_local({
                let store = store.clone();
                async move { store.send_status(check("done")).await }
            });
            ticks(5).await;
            // Signed out before the answer; then the request fails on the network.
            people.lifecycle.wipe(true).await.unwrap();
            hold.release();
            held.fail();
            assert_eq!(sent.await.unwrap(), Ok(Sent::Queued));
            store.when_persisted().await;
            let kept: Vec<String> = copied_outbox(&copies, ME, WS)
                .await
                .iter()
                .map(|e| e.task_id().to_string())
                .collect();
            assert_eq!(kept, ["a"]);

            people.lifecycle.attach_user(Some(ME)).await.unwrap();
            let back = people.store(ME, WS);
            let hold_back = back.acquire();
            settled(&back).await;
            back.flush().await;
            settled(&back).await;
            assert_eq!(server.statuses(), ["done"]);
            hold_back.release();
        })
        .await;
}

#[tokio::test]
async fn mod_569_one_that_fails_after_the_person_is_back_joins_the_new_store_in_front_of_their_newer_check_off(
) {
    LocalSet::new()
        .run_until(async {
            let server = server_with_a();
            let (_dir, copies) = copies();
            let people = People::new(&server, &copies);
            let store = people.store(ME, WS);
            let hold = store.acquire();
            settled(&store).await;
            let mut held = server.hold_next_status();
            let sent = spawn_local({
                let store = store.clone();
                async move { store.send_status(check("done")).await }
            });
            ticks(5).await;
            // The session drops (not a sign-out) and comes back at once.
            people.lifecycle.attach_user(None).await.unwrap();
            hold.release();
            people.lifecycle.attach_user(Some(ME)).await.unwrap();
            let back = people.store(ME, WS);
            let hold_back = back.acquire();
            settled(&back).await;
            // The old one is still on its way: the new check-off waits behind it.
            assert_eq!(back.send_status(check("todo")).await, Ok(Sent::Queued));
            held.fail();
            assert_eq!(sent.await.unwrap(), Ok(Sent::Queued));
            assert_eq!(waiting_kinds(&back), ["done", "todo"]);
            back.sync_now().await;
            back.flush().await;
            settled(&back).await;
            assert_eq!(server.statuses(), ["done", "todo"]);
            hold_back.release();
        })
        .await;
}

// ── account deletion (MOD-569) ──────────────────────────────────────────────

#[tokio::test]
async fn a_check_off_that_fails_after_the_account_is_deleted_leaves_nothing_on_the_device() {
    LocalSet::new()
        .run_until(async {
            let server = server_with_a();
            let (_dir, copies) = copies();
            let people = People::new(&server, &copies);
            let store = people.store(ME, WS);
            let hold = store.acquire();
            settled(&store).await;
            let mut held = server.hold_next_status();
            let sent = spawn_local({
                let store = store.clone();
                async move { store.send_status(check("done")).await }
            });
            ticks(5).await;
            people.lifecycle.wipe(false).await.unwrap();
            hold.release();
            held.fail();
            let _ = sent.await.unwrap();
            store.when_persisted().await;
            assert!(copy_keys(&copies).await.is_empty());
        })
        .await;
}

// ── a copy that can't be read (HV-12) ───────────────────────────────────────

/// The device copy, whose disk goes away when a sign-out cuts it down.
struct Failing(Rc<DeviceCopies>);

impl CopyStore<OutboxRow> for Failing {
    type Error = CopyError;

    async fn keys(&self) -> Result<Vec<String>, CopyError> {
        CopyStore::<OutboxRow>::keys(&*self.0).await
    }

    async fn keep_only_waiting(
        &self,
        _key: &str,
        _in_memory: &[OutboxRow],
        _handled: &HashSet<String>,
    ) -> Result<Option<usize>, CopyError> {
        Err(CopyError::Gone(Some(
            "The database connection is closing.".into(),
        )))
    }

    async fn delete_where(&self, matches: &dyn Fn(&str) -> bool) -> Result<(), CopyError> {
        CopyStore::<OutboxRow>::delete_where(&*self.0, matches).await
    }

    async fn clear(&self) -> Result<(), CopyError> {
        CopyStore::<OutboxRow>::clear(&*self.0).await
    }
}

#[tokio::test]
async fn a_copy_that_cant_be_read_at_sign_out_stays_whole_never_read_as_nothing_waits() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    let store = people.store(ME, WS);
    let hold = store.acquire();
    persisted(&store).await;
    store.went_offline();
    store.enqueue(OutboxEntry::create("op-1", task("on-the-plane")));
    store.when_persisted().await;
    // The disk goes away at the moment of sign-out.
    let failing = PersonLifecycle::new(LifecycleOptions {
        registry: people.registry.clone(),
        scope_of: Box::new(|_| 0),
        copies: Failing(copies.clone()),
        waiting: Box::new(|s: &TestStore| s.waiting_entries()),
        handled: Some(Box::new(|s: &TestStore| s.handled_ids())),
        counted: None,
    });
    let _ = failing.wipe(true).await;
    assert_eq!(copies.read(ME, WS).await.unwrap().unwrap().outbox.len(), 1);
    hold.release();
}
