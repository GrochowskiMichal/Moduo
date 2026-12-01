//! The Tasks device copy as sign-out sees it (NT-8, foundation NF-31's `DeviceData`): how many
//! writes still wait to sync, and the wipe that drops a person's rows but keeps what waits for
//! their next sign-in here (`docs/decisions/tasks.md`, "A sign-out keeps what waits to sync").
//!
//! The traps this file exists for:
//!   - **The copy and the running stores together** (`store.ts` passes the store's waiting
//!     entries and handled ids to the wipe): a store may hold a write it hasn't written to the copy
//!     yet, and the copy may still list one the store sent since. Each running store publishes
//!     both into `LiveOutboxes` whenever its outbox changes (stores are not `Send`; the log-out
//!     runs on the io runtime), and the count and the wipe join them with the copy. With no store
//!     running, the copy alone answers.
//!   - **Counting reads no table.** The count runs on the UI thread: ids or a count only.
//!   - **Unreadable is not empty.** A copy that can't be cut down stays whole, what waits in it
//!     too; the next sign-in or sign-out tries again.
//!   - **The running store stops with the session** (NT-14 owns it): nothing is written after the
//!     wipe because the store is disposed without persisting.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::{Arc, Mutex};

use futures::executor::block_on;
use moduo_sync_kernel::registry::{is_owned_by, owner_key, CopyStore};
use moduo_tasks_store::device_copy::{DeviceCopies, OutboxRow};

use crate::session::DeviceData;

/// What one running store holds: its waiting entries and the ids it sent or dropped.
#[derive(Clone, Default)]
struct Live {
    waiting: Vec<OutboxRow>,
    handled: HashSet<String>,
}

/// The running Tasks stores' outboxes, by copy key. The store glue publishes on every outbox
/// change and says when a store stopped.
#[derive(Clone, Default)]
pub struct LiveOutboxes(Arc<Mutex<HashMap<String, Live>>>);

impl LiveOutboxes {
    /// A running store's outbox now (`waiting_entries`, `handled_ids`).
    pub fn publish(
        &self,
        user: &str,
        workspace: &str,
        waiting: Vec<OutboxRow>,
        handled: Vec<String>,
    ) {
        if let Ok(mut all) = self.0.lock() {
            all.insert(
                owner_key(user, workspace),
                Live {
                    waiting,
                    handled: handled.into_iter().collect(),
                },
            );
        }
    }

    /// The store stopped (it wrote what it held to the copy, or handed it on).
    pub fn stopped(&self, user: &str, workspace: &str) {
        if let Ok(mut all) = self.0.lock() {
            all.remove(&owner_key(user, workspace));
        }
    }

    /// Every store of this person stopped and the wipe has read them (sign-out).
    pub fn stopped_user(&self, user: &str) {
        self.forget(user);
    }

    fn of(&self, user: &str) -> HashMap<String, Live> {
        self.0
            .lock()
            .map(|all| {
                all.iter()
                    .filter(|(k, _)| is_owned_by(k, user))
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn forget(&self, user: &str) {
        if let Ok(mut all) = self.0.lock() {
            all.retain(|k, _| !is_owned_by(k, user));
        }
    }
}

pub struct TasksData {
    copies: DeviceCopies,
    live: LiveOutboxes,
}

impl TasksData {
    /// The copy alone (no store runs).
    pub fn new(copies: DeviceCopies) -> Self {
        Self::with_live(copies, LiveOutboxes::default())
    }

    /// The copy and the running stores' outboxes.
    pub fn with_live(copies: DeviceCopies, live: LiveOutboxes) -> Self {
        Self { copies, live }
    }

    async fn keys_of(&self, user: &str) -> Vec<String> {
        CopyStore::<OutboxRow>::keys(&self.copies)
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(|k| is_owned_by(k, user))
            .collect()
    }

    /// Writes of this person's waiting, in their copies and their running stores (each once).
    pub async fn waiting_async(&self, user: &str) -> usize {
        let live = self.live.of(user);
        if live.is_empty() {
            return self.copies.waiting_count(user).await.unwrap_or(0);
        }
        let mut ids: BTreeSet<(String, String)> = self
            .copies
            .waiting_ids(user)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|(ws, id)| (owner_key(user, &ws), id))
            .collect();
        for (key, store) in &live {
            ids.extend(store.waiting.iter().map(|e| (key.clone(), e.id.clone())));
        }
        ids.iter()
            .filter(|(key, id)| !live.get(key).is_some_and(|s| s.handled.contains(id)))
            .count()
    }

    /// Drop this person's copies; with `keep_waiting`, what waits stays (in the copy or a running
    /// store), never what a running store already sent.
    pub async fn wipe_async(&self, user: &str, keep_waiting: bool) {
        let keys = self.keys_of(user).await;
        if !keep_waiting {
            self.live.forget(user);
            let doomed: HashSet<String> = keys.into_iter().collect();
            let _ =
                CopyStore::<OutboxRow>::delete_where(&self.copies, &|k| doomed.contains(k)).await;
            return;
        }
        let live = self.live.of(user);
        let mut all: BTreeSet<String> = keys.into_iter().collect();
        all.extend(live.keys().cloned());
        let none = Live::default();
        let mut empty = HashSet::new();
        for key in all {
            let store = live.get(&key).unwrap_or(&none);
            // An error leaves the copy whole: never read as "nothing waits".
            if let Ok(Some(0)) = CopyStore::<OutboxRow>::keep_only_waiting(
                &self.copies,
                &key,
                &store.waiting,
                &store.handled,
            )
            .await
            {
                empty.insert(key);
            }
        }
        if !empty.is_empty() {
            let _ =
                CopyStore::<OutboxRow>::delete_where(&self.copies, &|k| empty.contains(k)).await;
        }
    }
}

impl DeviceData for TasksData {
    fn waiting(&self, user: &str) -> usize {
        block_on(self.waiting_async(user))
    }

    fn wipe(&self, user: &str, keep_waiting: bool) {
        block_on(self.wipe_async(user, keep_waiting));
    }
}
