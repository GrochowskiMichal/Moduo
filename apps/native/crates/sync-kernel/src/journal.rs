//! What changed in one table since a reader last asked (step 2 of the native perf plan): the ids
//! whose held rows landed new or changed, the ids whose rows went, and whether the overlays moved.
//! A reader that keeps something per row (converted rows, an index, the device copy) redoes only
//! those ids.
//!
//! The trap it exists for: **never infer an empty change.** A whole read, a restore or a replaced
//! slice sets `full`: a reader that can't follow ids (one that missed a journal) rebuilds. The ids
//! stay exact even then, so one that kept up can still work per id.

use std::collections::HashSet;

/// One table's changes since the journal was last taken.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Journal {
    /// Read whole, restored or replaced: whoever can't follow the ids rebuilds.
    pub full: bool,
    /// Ids whose held row landed new or changed.
    pub upserted: HashSet<String>,
    /// Ids whose held row went (one back in `upserted` too went and came again: it moved).
    pub removed: HashSet<String>,
    /// An op's overlays were shown or dropped (their ids are in the sets above).
    pub overlays: bool,
}

impl Journal {
    pub fn is_empty(&self) -> bool {
        !self.full && !self.overlays && self.upserted.is_empty() && self.removed.is_empty()
    }

    /// Every id named, once.
    pub fn ids(&self) -> impl Iterator<Item = &str> {
        self.upserted.iter().map(String::as_str).chain(
            self.removed
                .iter()
                .filter(|id| !self.upserted.contains(*id))
                .map(String::as_str),
        )
    }
}

/// Where a landing says what it did, per id.
pub trait Note {
    fn upserted(&mut self, id: &str);
    fn removed(&mut self, id: &str);
}

/// Nobody listens.
impl Note for () {
    fn upserted(&mut self, _: &str) {}
    fn removed(&mut self, _: &str) {}
}

impl Note for Journal {
    fn upserted(&mut self, id: &str) {
        if !self.upserted.contains(id) {
            self.upserted.insert(id.to_string());
        }
    }

    fn removed(&mut self, id: &str) {
        if !self.removed.contains(id) {
            self.removed.insert(id.to_string());
        }
    }
}

/// Two journals told the same.
impl<A: Note, B: Note> Note for (A, B) {
    fn upserted(&mut self, id: &str) {
        self.0.upserted(id);
        self.1.upserted(id);
    }

    fn removed(&mut self, id: &str) {
        self.0.removed(id);
        self.1.removed(id);
    }
}

impl<N: Note + ?Sized> Note for &mut N {
    fn upserted(&mut self, id: &str) {
        (**self).upserted(id);
    }

    fn removed(&mut self, id: &str) {
        (**self).removed(id);
    }
}
