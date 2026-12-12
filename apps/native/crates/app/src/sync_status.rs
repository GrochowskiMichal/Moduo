//! The Tasks store's sync state, as the bottom bar's Offline capsule reads it (NT-8, LC-1;
//! `live-words.ts` offlineCapsule, `use-waited-long.ts`). The words live in [`crate::live`];
//! this holds what the store publishes and how long its changes have waited.
//!
//! The traps this file exists for:
//!   - **Fed, not owned.** The Tasks store publishes its offline flag, outbox length and sync
//!     error into the window state's [`SyncInput`] (from `poll`); the bar only reads it.
//!   - **Quiet while sending.** Online, every check-off waits a moment in the outbox: the clock
//!     starts when the first change starts waiting (offline too) and resets once all is sent, so
//!     the bar says "2 waiting to sync" only once something has waited [`PENDING_QUIET`].

use std::time::Duration;

use crate::live::{OfflineInput, PENDING_QUIET};

/// What the store's snapshot says of its sync, and since when its changes have waited.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SyncInput {
    pub offline: bool,
    /// Writes waiting to sync.
    pub pending: usize,
    pub sync_error: Option<String>,
    /// The window's clock when the first of the waiting changes started waiting.
    pub waiting_since: Option<f64>,
}

impl SyncInput {
    /// A new snapshot's state at `now`: the wait keeps its start while anything still waits.
    pub fn next(
        &self,
        offline: bool,
        pending: usize,
        sync_error: Option<String>,
        now: f64,
    ) -> Self {
        let waiting_since = (pending > 0).then(|| self.waiting_since.unwrap_or(now));
        Self {
            offline,
            pending,
            sync_error,
            waiting_since,
        }
    }

    /// Something has waited at least [`PENDING_QUIET`] by `now`.
    pub fn waited_long(&self, now: f64) -> bool {
        self.waiting_since
            .is_some_and(|since| now - since >= PENDING_QUIET.as_secs_f64())
    }

    /// How long until the wait counts as long (None: nothing waits, or it already does).
    pub fn quiet_left(&self, now: f64) -> Option<Duration> {
        let since = self.waiting_since?;
        let left = PENDING_QUIET.as_secs_f64() - (now - since);
        (left > 0.0).then(|| Duration::from_secs_f64(left))
    }

    /// The Offline capsule's input at `now`.
    pub fn offline_input(&self, now: f64) -> OfflineInput {
        OfflineInput {
            offline: self.offline,
            pending: self.pending,
            sync_error: self.sync_error.clone(),
            waited_long: self.waited_long(now),
        }
    }
}
