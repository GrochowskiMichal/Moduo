//! Writes shown before the server has them (`overlay.ts`). A write is an op with an id; its
//! changes lie over the server's rows until its answer comes back. The answer lands as a row (by
//! the `Answer` landing rule) and the op's overlays go; a refusal takes only that op's overlays
//! away, so one field rolls back to what the server holds and nothing reloads. A Realtime echo of
//! the write is a server row like any other: it lands under the overlay (stamp rule) and the
//! overlay stays on top until the answer.

use std::sync::atomic::{AtomicU64, Ordering};

use indexmap::IndexMap;

use crate::landing::SyncRow;

static LAST_OP: AtomicU64 = AtomicU64::new(0);

/// A fresh op id, unique for the process's life (never persisted).
pub fn next_op() -> u64 {
    LAST_OP.fetch_add(1, Ordering::Relaxed) + 1
}

/// Overlays keyed by the op that made them, in the order they were added.
pub struct OverlayStack<O> {
    items: Vec<(u64, O)>,
}

impl<O> Default for OverlayStack<O> {
    fn default() -> Self {
        Self { items: Vec::new() }
    }
}

impl<O> OverlayStack<O> {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(&mut self, op: u64, item: O) {
        self.items.push((op, item));
    }

    /// Take every overlay of `op` away; returns what went.
    pub fn drop(&mut self, op: u64) -> Vec<O> {
        let (gone, kept) = std::mem::take(&mut self.items)
            .into_iter()
            .partition(|(o, _)| *o == op);
        self.items = kept;
        gone.into_iter().map(|(_, item)| item).collect()
    }

    /// Every overlay, oldest first.
    pub fn list(&self) -> Vec<O>
    where
        O: Clone,
    {
        self.items.iter().map(|(_, item)| item.clone()).collect()
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }
}

/// A change shown over one row table: a field patch, a new row, a removal.
#[derive(Clone)]
pub enum RowOverlay<R: SyncRow> {
    Patch { id: String, fields: R::Fields },
    Insert(R),
    Remove(String),
}

/// The rows as shown: `rows` with `overlays` laid over in order. A new row shown under
/// `tmp-<id>` ("still saving") goes once its own row `<id>` is held: a Realtime insert can come
/// before the answer, and it shows once.
pub fn with_overlays<R: SyncRow>(rows: &IndexMap<String, R>, overlays: &[RowOverlay<R>]) -> Vec<R> {
    if overlays.is_empty() {
        return rows.values().cloned().collect();
    }
    let mut map = rows.clone();
    for o in overlays {
        match o {
            RowOverlay::Insert(row) => {
                if let Some(real) = row.id().strip_prefix("tmp-") {
                    if map.contains_key(real) {
                        continue;
                    }
                }
                map.insert(row.id().to_string(), row.clone());
            }
            RowOverlay::Remove(id) => {
                map.shift_remove(id);
            }
            RowOverlay::Patch { id, fields } => {
                if let Some(row) = map.get_mut(id) {
                    row.apply(fields);
                }
            }
        }
    }
    map.into_values().collect()
}

/// What one write does as it goes: show its changes, land its answer, or roll back.
pub trait WriteHooks {
    type Change;
    type Answer;
    fn show(&mut self, op: u64, changes: &[Self::Change]);
    fn settled(&mut self, op: u64, answers: Option<Self::Answer>);
    fn failed(&mut self, op: u64);
}

/// A write on its way: show more under it, then settle or fail it, once.
pub struct OpenWrite<H: WriteHooks> {
    op: u64,
    open: bool,
    hooks: H,
}

/// One write's life: `add` lays changes over the rows, `settle` lands the answer (and drops the
/// op's overlays), `fail` drops them. After the first settle or fail, nothing more happens.
pub fn open_write<H: WriteHooks>(hooks: H) -> OpenWrite<H> {
    OpenWrite {
        op: next_op(),
        open: true,
        hooks,
    }
}

impl<H: WriteHooks> OpenWrite<H> {
    pub fn op(&self) -> u64 {
        self.op
    }

    pub fn hooks(&self) -> &H {
        &self.hooks
    }

    pub fn add(&mut self, changes: &[H::Change]) {
        if !self.open || changes.is_empty() {
            return;
        }
        self.hooks.show(self.op, changes);
    }

    pub fn settle(&mut self, answers: Option<H::Answer>) {
        if !self.open {
            return;
        }
        self.open = false;
        self.hooks.settled(self.op, answers);
    }

    pub fn fail(&mut self) {
        if !self.open {
            return;
        }
        self.open = false;
        self.hooks.failed(self.op);
    }
}
