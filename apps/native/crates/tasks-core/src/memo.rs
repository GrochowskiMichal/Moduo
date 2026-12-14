//! Caches on `Arc` identity (`derived.ts` `cached`, `cached2`, `cached3`).
//!
//! The trap: a list redraws when its `Arc` changes, so a selector must hand back the very same
//! `Arc` while its inputs are the same `Arc`s. Like TypeScript's `WeakMap`, an entry is keyed by
//! its first input without keeping it alive, and goes once that input is dropped; the other inputs
//! are compared by identity (an `Arc`) or value (an id, a day) against the last call.

use std::sync::{Arc, Mutex, OnceLock, Weak};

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

/// A derived table worked out on its first read, then kept (native perf plan, step 4): the views
/// read few of `TasksData`'s maps, so the rest cost nothing until something asks. A clone shares
/// the value, worked out or not.
pub struct Lazy<T> {
    cell: Arc<OnceLock<Arc<T>>>,
    init: Arc<dyn Fn() -> T + Send + Sync>,
}

impl<T> Clone for Lazy<T> {
    fn clone(&self) -> Self {
        Self {
            cell: self.cell.clone(),
            init: self.init.clone(),
        }
    }
}

impl<T> Lazy<T> {
    /// Worked out by `init` on the first read.
    pub fn new(init: impl Fn() -> T + Send + Sync + 'static) -> Self {
        Self {
            cell: Arc::new(OnceLock::new()),
            init: Arc::new(init),
        }
    }

    /// The value, worked out now if no read has yet.
    pub fn get(&self) -> &Arc<T> {
        self.cell.get_or_init(|| Arc::new((self.init)()))
    }

    /// Whether a read has worked it out.
    pub fn is_ready(&self) -> bool {
        self.cell.get().is_some()
    }
}

impl<T> std::ops::Deref for Lazy<T> {
    type Target = T;

    fn deref(&self) -> &T {
        self.get()
    }
}

impl<T: std::fmt::Debug> std::fmt::Debug for Lazy<T> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self.cell.get() {
            Some(v) => v.fmt(f),
            None => f.write_str("Lazy(unread)"),
        }
    }
}
