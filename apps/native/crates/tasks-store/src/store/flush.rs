//! The store's side of an outbox drain (NT-8, `store.ts` `flush` :1872-1930) and where a late
//! write goes when no store takes it. Split from `writes` for the 32 KB ratchet.
//!
//! The traps this file exists for:
//!   - **Held, not jumped.** An entry whose task has an older status write on its way live waits
//!     for it (MOD-587), then the head is picked again: one that failed came back in front.
//!   - **A refusal is said once.** It leaves the outbox (FIFO policy), its change rolls back, and a
//!     `Refusal` in the server's words is kept for the app's toast; it is never retried.
//!   - **A late write keeps its place**: in the copy, in front of what waits for its task.

use moduo_sync_kernel::outbox::{Before, Drain};

use super::status_order;
use super::writes::{field, Answers, OutboxEntry, Refusal};
use super::{ServerError, Store, TasksServer};
use crate::device_copy::{CopyWrite, DeviceCopies};

/// The store's side of a drain.
pub(super) struct Flush<'a, S: TasksServer> {
    pub store: &'a Store<S>,
}

impl<S: TasksServer> Drain<OutboxEntry> for Flush<'_, S> {
    type Value = Answers;
    type Error = ServerError;

    fn running(&self) -> bool {
        !self.store.inner.borrow().offline && !self.store.is_disposed()
    }

    /// An older status write for its task still on its way live: wait for it (MOD-587). One that
    /// failed came back in front: pick again. Queued while a drop waited its turn: after that one.
    async fn before(&mut self, entry: &OutboxEntry) -> Before {
        let store = self.store;
        if store
            .writes
            .turns
            .held_back(entry.task_id(), entry.id())
            .await
        {
            return Before::Skip;
        }
        let key = store.live_key(entry.task_id());
        if !status_order::is_live(&key) {
            return Before::Send;
        }
        status_order::wait_while(|| status_order::is_live(&key)).await;
        Before::Skip
    }

    async fn send(&mut self, entry: &OutboxEntry) -> Result<Answers, ServerError> {
        self.store.send_entry(entry).await
    }

    fn is_network(&self, error: &ServerError) -> bool {
        *error == ServerError::Network
    }

    fn sent(&mut self, entry: OutboxEntry, answers: Answers, _was_queued: bool) {
        self.store.land_answers(answers);
        self.store.entry_done(&entry);
        self.store.mark_dirty();
    }

    /// Refused: it won't go through later either. It left the outbox; say so and show what the
    /// server holds.
    fn refused(&mut self, entry: OutboxEntry, error: ServerError) {
        self.store.entry_done(&entry);
        let title = match &entry {
            OutboxEntry::Create { task, .. } => {
                let t = field(task, "title");
                format!(
                    "Couldn't sync “{}”",
                    if t.is_empty() { "Untitled" } else { t }
                )
            }
            OutboxEntry::Status { .. } => "Couldn't sync a change".into(),
        };
        self.store.writes.refusals.borrow_mut().push(Refusal {
            title,
            why: error.to_string(),
        });
    }

    fn offline(&mut self, _entry: OutboxEntry, _error: ServerError) {
        self.store.went_offline();
    }
}

/// Keep a late write in the person's device copy, in front of what waits there for its task.
pub(super) async fn keep_late(copies: &DeviceCopies, user: &str, ws: &str, entry: &OutboxEntry) {
    let Ok(copy) = copies.read(user, ws).await else {
        return;
    };
    let mut rows = copy.map(|c| c.outbox).unwrap_or_default();
    rows.retain(|r| r.id != entry.id());
    let at = rows
        .iter()
        .position(|r| OutboxEntry::from_row(r).is_some_and(|e| e.task_id() == entry.task_id()));
    rows.insert(at.unwrap_or(rows.len()), entry.to_row());
    let _ = copies
        .write(
            user,
            ws,
            CopyWrite {
                outbox: Some(rows),
                ..CopyWrite::default()
            },
        )
        .await;
}
