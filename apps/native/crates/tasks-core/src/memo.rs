//! Caches on `Arc` identity (`derived.ts` `cached`, `cached2`, `cached3`).
//!
//! The trap: a list redraws when its `Arc` changes, so a selector must hand back the very same
//! `Arc` while its inputs are the same `Arc`s. Like TypeScript's `WeakMap`, an entry is keyed by
//! its first input without keeping it alive, and goes once that input is dropped; the other inputs
//! are compared by identity (an `Arc`) or value (an id, a day) against the last call.

use std::sync::{Arc, Mutex, Weak};

/// How the inputs after the first are compared.
pub trait Same: Clone {
    fn same(&self, other: &Self) -> bool;
}

impl<T: ?Sized> Same for Arc<T> {
    fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(self, other)
    }
}

impl Same for () {
    fn same(&self, _: &Self) -> bool {
        true
    }
}

impl Same for String {
    fn same(&self, other: &Self) -> bool {
        self == other
    }
}

impl Same for Option<String> {
    fn same(&self, other: &Self) -> bool {
        self == other
    }
}

impl<A: Same, B: Same> Same for (A, B) {
    fn same(&self, other: &Self) -> bool {
        self.0.same(&other.0) && self.1.same(&other.1)
    }
}

struct Slot<A, K, R> {
    first: Weak<A>,
    rest: K,
    out: Arc<R>,
}

/// One selector's cache.
pub struct Memo<A, K, R> {
    slots: Mutex<Vec<Slot<A, K, R>>>,
}

impl<A, K, R> Default for Memo<A, K, R> {
    fn default() -> Self {
        Memo {
            slots: Mutex::new(Vec::new()),
        }
    }
}

impl<A, K: Same, R> Memo<A, K, R> {
    /// The cached result for these inputs, else `compute`'s, kept for next time. `compute` runs
    /// outside the lock, so it may call other selectors.
    pub fn get(&self, first: &Arc<A>, rest: K, compute: impl FnOnce() -> R) -> Arc<R> {
        let at = Arc::as_ptr(first);
        {
            let slots = self.slots.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(slot) = slots
                .iter()
                .find(|s| std::ptr::eq(s.first.as_ptr(), at) && s.first.strong_count() > 0)
            {
                if slot.rest.same(&rest) {
                    return slot.out.clone();
                }
            }
        }
        let out = Arc::new(compute());
        let mut slots = self.slots.lock().unwrap_or_else(|e| e.into_inner());
        slots.retain(|s| s.first.strong_count() > 0 && !std::ptr::eq(s.first.as_ptr(), at));
        slots.push(Slot {
            first: Arc::downgrade(first),
            rest,
            out: out.clone(),
        });
        out
    }
}
