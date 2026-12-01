//! What waits for the network (`outbox.ts`). A write that can't go now waits in an outbox kept
//! with the device copy and is sent in order, each entry under its own id, so a resend never
//! makes a second row. Two policies:
//!
//!   - **`FifoDropOnRefusal`** (Tasks' captures and check-offs): the head goes first; a refusal
//!     won't go through later either, so it leaves the outbox (the caller says so) and the next
//!     one goes.
//!   - **`HoldFailedForRetry`** (Chat's sends): a refused entry stays, marked failed ("Not sent ·
//!     Retry"), and is skipped; later entries go.
//!
//! A lost network stops the drain either way: the head waits for the network.
//!
//! The web outbox's multi-tab parts (`adopt`, `merged`, `othersWaiting`, `goneElsewhere`) are
//! not here: the desktop app has one writer per device copy. `handled` stays: a sign-out's
//! cut-down copy must not bring back an entry this outbox sent or dropped.

use std::cell::RefCell;
use std::future::{ready, Future};

use indexmap::IndexSet;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OutboxPolicy {
    FifoDropOnRefusal,
    HoldFailedForRetry,
}

/// An outbox entry: sent under its own id, so a resend is the same write.
pub trait OutboxEntry {
    fn id(&self) -> &str;
}

pub struct Outbox<E: OutboxEntry> {
    entries: Vec<E>,
    /// Sent or dropped by this outbox, in that order.
    handled: IndexSet<String>,
    policy: OutboxPolicy,
    /// Hold policy: whether an entry was refused and waits for a Retry.
    is_failed: Box<dyn Fn(&E) -> bool>,
}

impl<E: OutboxEntry> Outbox<E> {
    pub fn new(policy: OutboxPolicy) -> Self {
        Self::with_failed(policy, Box::new(|_| false))
    }

    pub fn with_failed(policy: OutboxPolicy, is_failed: Box<dyn Fn(&E) -> bool>) -> Self {
        Self {
            entries: Vec::new(),
            handled: IndexSet::new(),
            policy,
            is_failed,
        }
    }

    pub fn policy(&self) -> OutboxPolicy {
        self.policy
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Every entry, in order.
    pub fn list(&self) -> &[E] {
        &self.entries
    }

    pub fn find(&self, matches: impl Fn(&E) -> bool) -> Option<&E> {
        self.entries.iter().find(|e| matches(e))
    }

    pub fn some(&self, matches: impl Fn(&E) -> bool) -> bool {
        self.entries.iter().any(matches)
    }

    pub fn has(&self, id: &str) -> bool {
        self.entries.iter().any(|e| e.id() == id)
    }

    pub fn get_mut(&mut self, id: &str) -> Option<&mut E> {
        self.entries.iter_mut().find(|e| e.id() == id)
    }

    pub fn push(&mut self, entry: E) {
        self.entries.push(entry);
    }

    /// Put `entry` in front of the first entry `matches` picks, or at the end when none does: a
    /// write that was on its way live is older than those. Answers whether it went in front.
    pub fn push_before(&mut self, entry: E, matches: impl Fn(&E) -> bool) -> bool {
        match self.entries.iter().position(matches) {
            Some(i) => {
                self.entries.insert(i, entry);
                true
            }
            None => {
                self.entries.push(entry);
                false
            }
        }
    }

    /// The entry to send next, or none. FIFO: the head, if `ready`. Hold: the first entry that
    /// isn't failed and is `ready` (a send waiting on its files holds only itself).
    pub fn next(&self, ready: impl Fn(&E) -> bool) -> Option<&E> {
        match self.policy {
            OutboxPolicy::FifoDropOnRefusal => self.entries.first().filter(|e| ready(e)),
            OutboxPolicy::HoldFailedForRetry => self
                .entries
                .iter()
                .find(|e| !(self.is_failed)(e) && ready(e)),
        }
    }

    /// An entry leaves for good (sent, dropped, discarded): no copy brings it back.
    pub fn remove(&mut self, id: &str) -> Option<E> {
        self.handled.insert(id.to_string());
        let i = self.entries.iter().position(|e| e.id() == id)?;
        Some(self.entries.remove(i))
    }

    /// Whether this outbox sent or dropped it.
    pub fn is_handled(&self, id: &str) -> bool {
        self.handled.contains(id)
    }

    /// Every id this outbox sent or dropped (a sign-out's cut-down copy must not bring one back).
    pub fn handled_ids(&self) -> Vec<String> {
        self.handled.iter().cloned().collect()
    }

    /// Forget every entry (the store is disposed).
    pub fn clear(&mut self) {
        self.entries.clear();
    }
}

/// What a drain does before a send.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Before {
    Send,
    /// It left meanwhile: pick again.
    Skip,
    Stop,
}

/// The caller's side of a drain.
pub trait Drain<E: OutboxEntry> {
    type Value;
    type Error;

    fn running(&self) -> bool {
        true
    }
    fn ready(&self, _entry: &E) -> bool {
        true
    }
    fn before(&mut self, _entry: &E) -> impl Future<Output = Before> {
        ready(Before::Send)
    }
    fn send(&mut self, entry: &E) -> impl Future<Output = Result<Self::Value, Self::Error>>;
    fn is_network(&self, error: &Self::Error) -> bool;
    /// `was_queued`: it was still in the outbox when its answer came (an echo may have taken it).
    fn sent(&mut self, entry: E, value: Self::Value, was_queued: bool);
    fn refused(&mut self, entry: E, error: Self::Error);
    fn offline(&mut self, entry: E, error: Self::Error);
}

/// Send what waits, in order, one at a time, until the outbox has nothing ready or the network
/// goes. The outbox's policy decides a refusal: FIFO removes the entry (then `refused`); hold
/// leaves it (`refused` marks it). The outbox is never borrowed across a send, so writes made
/// meanwhile join it.
pub async fn drain_outbox<E, D>(outbox: &RefCell<Outbox<E>>, run: &mut D)
where
    E: OutboxEntry + Clone,
    D: Drain<E>,
{
    loop {
        if !run.running() {
            return;
        }
        let Some(entry) = outbox.borrow().next(|e| run.ready(e)).cloned() else {
            return;
        };
        match run.before(&entry).await {
            Before::Stop => return,
            Before::Skip => continue,
            Before::Send => {}
        }
        if !run.running() {
            return;
        }
        match run.send(&entry).await {
            Ok(value) => {
                let was_queued = outbox.borrow_mut().remove(entry.id()).is_some();
                run.sent(entry, value, was_queued);
            }
            Err(error) if run.is_network(&error) => {
                run.offline(entry, error);
                return;
            }
            Err(error) => {
                let fifo = outbox.borrow().policy() == OutboxPolicy::FifoDropOnRefusal;
                if fifo {
                    outbox.borrow_mut().remove(entry.id());
                }
                run.refused(entry, error);
            }
        }
    }
}

/// Waits that grow while the network stays away: `base`, ×2 each time, at most `max`.
pub struct Backoff {
    tries: u32,
    base: u64,
    max: u64,
}

impl Backoff {
    pub fn new(base: u64, max: u64) -> Self {
        Self {
            tries: 0,
            base,
            max,
        }
    }

    #[allow(clippy::should_implement_trait)]
    pub fn next(&mut self) -> u64 {
        let factor = 1u64.checked_shl(self.tries).unwrap_or(u64::MAX);
        self.tries = self.tries.saturating_add(1);
        self.base.saturating_mul(factor).min(self.max)
    }

    pub fn reset(&mut self) {
        self.tries = 0;
    }
}
