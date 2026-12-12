//! Publishing (step 2 of the native perf plan). A change only marks the snapshot stale; it is
//! built when someone reads it (`snapshot`, always fresh) and sent to subscribers at most once a
//! frame (`Timing::publish_ms`, 250 ms while a first load lands).
//!
//! The traps this file exists for:
//!   - **A burst publishes once or twice, not per event.** The first change after a quiet spell
//!     goes at once (an edit you make shows on the next frame); the rest wait for the frame, and
//!     the caller's timer sends them (`publish_due_at`, `publish_pending`): the store never sleeps.
//!   - **The first paint, an error and a stop never wait.**
//!   - **Each snapshot says what changed** since the last one published (`Snapshot::changes`).

use std::sync::Arc;

use tokio::sync::watch;

use super::snapshot::{Changes, Snapshot};
use super::{Store, TasksServer, SYNC_TABLES};

impl<S: TasksServer> Store<S> {
    /// What every reader gets: the rows as they are now; the same `Arc` until the next change.
    pub fn snapshot(&self) -> Arc<Snapshot> {
        if self.stale.get() {
            self.build();
        }
        self.built.borrow().clone()
    }

    /// The snapshot built from scratch over the same tables (tests: the incremental one must equal
    /// it). Reads `snapshot` first, so no journal is lost to it.
    #[doc(hidden)]
    pub fn snapshot_rebuilt(&self) -> Snapshot {
        let current = self.snapshot();
        let mut guard = self.inner.borrow_mut();
        let i = &mut *guard;
        let base = Snapshot {
            workspace_id: current.workspace_id.clone(),
            user_id: current.user_id.clone(),
            ..Snapshot::default()
        };
        let mut lists = super::lists::Lists::default();
        let mut changes = Changes::default();
        lists.build(&mut i.tables, &self.tz, base, &mut changes)
    }

    /// Every snapshot published (at most one a frame when `publish_ms` is set).
    pub fn subscribe(&self) -> watch::Receiver<Arc<Snapshot>> {
        self.tx.subscribe()
    }

    /// Bumped whenever a publish waits for its frame: the caller's timer wakes on it.
    pub fn deferred(&self) -> watch::Receiver<u64> {
        self.deferred.subscribe()
    }

    /// When the snapshot that waits is due to be published (`None`: nothing waits).
    pub fn publish_due_at(&self) -> Option<i64> {
        self.unsent
            .get()
            .then(|| self.published_at.get().saturating_add(self.window_ms()))
    }

    /// Publish what waits now (the caller's timer, once `publish_due_at` has come).
    pub fn publish_pending(&self) {
        if self.unsent.get() {
            self.publish();
        }
    }

    /// Something changed: published now, or once its frame is due.
    pub(crate) fn changed(&self) {
        self.stale.set(true);
        self.unsent.set(true);
        if self.due_now() {
            self.publish();
        } else {
            self.deferred.send_modify(|n| *n = n.wrapping_add(1));
        }
    }

    /// Something changed that subscribers must have at once (the outbox, a stop).
    pub(crate) fn changed_now(&self) {
        self.stale.set(true);
        self.unsent.set(true);
        self.publish();
    }

    fn window_ms(&self) -> i64 {
        if self.bulk.get() {
            self.timing.bulk_publish_ms
        } else {
            self.timing.publish_ms
        }
    }

    fn due_now(&self) -> bool {
        let window = self.window_ms();
        if window <= 0 {
            return true;
        }
        // The first paint, an error and a stop never wait.
        let urgent = self.inner.try_borrow().is_ok_and(|i| {
            let last = self.tx.borrow();
            i.disposed || i.loaded != last.loaded || i.error != last.error
        });
        urgent || self.now().saturating_sub(self.published_at.get()) >= window
    }

    fn build(&self) {
        // A reader inside a borrow of the tables keeps the last snapshot.
        let Ok(mut guard) = self.inner.try_borrow_mut() else {
            return;
        };
        let i = &mut *guard;
        let truncated = SYNC_TABLES
            .iter()
            .filter_map(|t| i.tables.get(&t.table).and_then(|c| c.truncated.clone()))
            .collect();
        let base = Snapshot {
            workspace_id: self.workspace_id.clone(),
            user_id: self.user_id.clone(),
            loaded: i.loaded,
            error: i.error.clone(),
            sync_error: i.sync_error.clone(),
            from_cache: i.from_cache,
            rest_loaded: i.rest_loaded,
            offline: i.offline,
            pending: self.writes.outbox.borrow().len(),
            truncated,
            ..Snapshot::default()
        };
        let mut snap = i.lists.build(&mut i.tables, &self.tz, base, &mut i.pending);
        i.rev += 1;
        snap.rev = i.rev;
        snap.store = i.store;
        snap.changes = Arc::new(i.pending.clone());
        drop(guard);
        *self.built.borrow_mut() = Arc::new(snap);
        self.stale.set(false);
    }

    fn publish(&self) {
        if self.stale.get() {
            self.build();
            if self.stale.get() {
                return;
            }
        }
        if !self.unsent.replace(false) {
            return;
        }
        let snap = self.built.borrow().clone();
        if let Ok(mut i) = self.inner.try_borrow_mut() {
            i.pending = Changes::after_publish(snap.rev, &snap.changes);
        }
        self.published_at.set(self.now());
        self.tx.send_replace(snap);
    }
}
