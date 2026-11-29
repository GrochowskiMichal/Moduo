//! The Tasks device copy as sign-out sees it (NT-8, foundation NF-31's `DeviceData`): how many
//! writes still wait to sync, and the wipe that drops a person's rows but keeps what waits for
//! their next sign-in here (`docs/decisions/tasks.md`, "A sign-out keeps what waits to sync").
//!
//! The traps this file exists for:
//!   - **The copy is the truth.** A capture or a check-off is written into the copy's outbox the
//!     moment it is queued, so the count and the wipe read the copy, whichever thread asks (the
//!     log-out runs on the io runtime) and whether or not a store is running.
//!   - **Unreadable is not empty.** A copy that can't be cut down stays whole, what waits in it
//!     too; the next sign-in or sign-out tries again.
//!   - **The running store stops with the session** (NT-14 owns it): nothing is written after the
//!     wipe because the store is disposed without persisting.

use std::collections::HashSet;

use futures::executor::block_on;
use moduo_sync_kernel::registry::{is_owned_by, CopyStore};
use moduo_tasks_store::device_copy::{DeviceCopies, OutboxRow};

use crate::session::DeviceData;

pub struct TasksData {
    copies: DeviceCopies,
}

impl TasksData {
    pub fn new(copies: DeviceCopies) -> Self {
        Self { copies }
    }

    async fn keys_of(&self, user: &str) -> Vec<String> {
        CopyStore::<OutboxRow>::keys(&self.copies)
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(|k| is_owned_by(k, user))
            .collect()
    }

    /// Writes of this person's waiting in their copies.
    pub async fn waiting_async(&self, user: &str) -> usize {
        let mut n = 0;
        for key in self.keys_of(user).await {
            let Some((_, ws)) = key.split_once(':') else {
                continue;
            };
            if let Ok(Some(copy)) = self.copies.read(user, ws).await {
                n += copy.outbox.len();
            }
        }
        n
    }

    /// Drop this person's copies; with `keep_waiting`, what waits stays.
    pub async fn wipe_async(&self, user: &str, keep_waiting: bool) {
        let keys = self.keys_of(user).await;
        if !keep_waiting {
            let doomed: HashSet<String> = keys.into_iter().collect();
            let _ =
                CopyStore::<OutboxRow>::delete_where(&self.copies, &|k| doomed.contains(k)).await;
            return;
        }
        let mut empty = HashSet::new();
        for key in keys {
            // An error leaves the copy whole: never read as "nothing waits".
            if let Ok(Some(0)) =
                CopyStore::<OutboxRow>::keep_only_waiting(&self.copies, &key, &[], &HashSet::new())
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
