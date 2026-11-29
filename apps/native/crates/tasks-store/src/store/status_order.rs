//! Status writes in order (MOD-587, `status-order.ts` and `status-turns.ts`). The server applies
//! a task's status ops in the order they arrive, so a status write for a task never leaves while
//! an older one for it is on its way: it waits in the outbox, and the flush holds it until the
//! live one has answered (or failed and gone back in front).
//!
//! The traps this file exists for:
//!   - **Across stores.** Live writes are kept per person, workspace and task for the thread (the
//!     app's one UI thread), not per store: a store that stopped (a sign-out, a lost session) may
//!     still have one out when the next store for that person opens (MOD-569).
//!   - **No lost wake-up.** A waiter registers for the next wake before it checks, so a write that
//!     ends between the check and the wait still wakes it.
//!   - **Turns.** A status write waiting its turn (a drop's status part) holds back what is queued
//!     for its task after it (`queue_behind`) until it has gone live or given up.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::pin::pin;
use std::rc::Rc;

use tokio::sync::Notify;

thread_local! {
    /// Live status writes on their way, by `<person>:<workspace>:<task>`, counted.
    static LIVE: RefCell<HashMap<String, usize>> = RefCell::new(HashMap::new());
    /// Who waits for a task's turn; woken when anything may have freed one.
    static WAKE: Rc<Notify> = Rc::new(Notify::new());
}

/// Whether a live status write for this key is on its way.
pub fn is_live(key: &str) -> bool {
    LIVE.with(|live| live.borrow().contains_key(key))
}

/// A live status write on its way until this drops (with its fallback done).
pub struct LiveGuard(String);

/// Mark a live status write for `key` as on its way.
pub fn track(key: String) -> LiveGuard {
    LIVE.with(|live| *live.borrow_mut().entry(key.clone()).or_insert(0) += 1);
    LiveGuard(key)
}

impl Drop for LiveGuard {
    fn drop(&mut self) {
        LIVE.with(|live| {
            let mut live = live.borrow_mut();
            if let Some(n) = live.get_mut(&self.0) {
                *n -= 1;
                if *n == 0 {
                    live.remove(&self.0);
                }
            }
        });
        wake();
    }
}

/// Something that held a task's turn moved on (an answer, the network, a stopped store).
pub fn wake() {
    WAKE.with(|n| n.notify_waiters());
}

/// Wait until `waiting` answers false, re-checking at every wake.
pub async fn wait_while(waiting: impl Fn() -> bool) {
    let notify = WAKE.with(Rc::clone);
    loop {
        let mut next = pin!(notify.notified());
        next.as_mut().enable();
        if !waiting() {
            return;
        }
        next.await;
    }
}

/// Wait for the next wake, unless `still` already answers false (registered before the check).
pub async fn next_wake_if(still: impl Fn() -> bool) -> bool {
    let notify = WAKE.with(Rc::clone);
    let mut next = pin!(notify.notified());
    next.as_mut().enable();
    if !still() {
        return false;
    }
    next.await;
    true
}

/// A status write waiting its turn. What is queued for its task while it waits is newer: it
/// waits behind it (`blocks`).
#[derive(Default)]
pub struct Turn {
    blocks: RefCell<HashSet<String>>,
    ended: Cell<bool>,
}

impl Turn {
    pub fn blocks(&self, entry_id: &str) -> bool {
        self.blocks.borrow().contains(entry_id)
    }
}

/// Status writes waiting their turn, by task, oldest first.
#[derive(Default)]
pub struct StatusTurns {
    by_task: RefCell<HashMap<String, Vec<Rc<Turn>>>>,
}

impl StatusTurns {
    /// Take a place in line for a status write to this task.
    pub fn take(&self, task_id: &str) -> Rc<Turn> {
        let turn = Rc::new(Turn::default());
        self.by_task
            .borrow_mut()
            .entry(task_id.to_string())
            .or_default()
            .push(turn.clone());
        turn
    }

    /// Give the place up (gone live or given up), and wake whoever waits.
    pub fn end(&self, task_id: &str, turn: &Rc<Turn>) {
        turn.ended.set(true);
        let mut by_task = self.by_task.borrow_mut();
        if let Some(turns) = by_task.get_mut(task_id) {
            turns.retain(|t| !Rc::ptr_eq(t, turn));
            if turns.is_empty() {
                by_task.remove(task_id);
            }
        }
        drop(by_task);
        wake();
    }

    /// An outbox entry queued for this task now is newer than every turn waiting: after them.
    pub fn queue_behind(&self, task_id: &str, entry_id: &str) {
        if let Some(turns) = self.by_task.borrow().get(task_id) {
            for t in turns {
                t.blocks.borrow_mut().insert(entry_id.to_string());
            }
        }
    }

    /// Whether an outbox entry is queued behind a turn that still waits.
    pub fn holding(&self, task_id: &str, entry_id: &str) -> bool {
        self.by_task
            .borrow()
            .get(task_id)
            .is_some_and(|turns| turns.iter().any(|t| !t.ended.get() && t.blocks(entry_id)))
    }

    /// For the flush: while the entry is held back, wait for the next wake and answer true (pick
    /// the head again). Never only for the turn: an older write can come back in front.
    pub async fn held_back(&self, task_id: &str, entry_id: &str) -> bool {
        next_wake_if(|| self.holding(task_id, entry_id)).await
    }
}
