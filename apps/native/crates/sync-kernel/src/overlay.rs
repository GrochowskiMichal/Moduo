//! Writes shown before the server has them (`overlay.ts`). A write is an op with an id; its
//! changes lie over the server's rows until its answer comes back. The answer lands as a row (by
//! the `Answer` landing rule) and the op's overlays go; a refusal takes only that op's overlays
//! away, so one field rolls back to what the server holds and nothing reloads. A Realtime echo of
//! the write is a server row like any other: it lands under the overlay (stamp rule) and the
//! overlay stays on top until the answer.

use std::collections::{HashMap, HashSet};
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

    /// Every overlay, oldest first, without a copy.
    pub fn iter(&self) -> impl Iterator<Item = &O> {
        self.items.iter().map(|(_, item)| item)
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
    let effect = OverlayEffect::of(rows, overlays);
    effect.shown(rows).cloned().collect()
}

/// What a table's overlays do to its held rows, worked out per id: never a copy of the table. It
/// is exactly `rows` with the overlays laid over in order (as an `IndexMap` takes inserts and
/// removals): a held row changed in place, a held row taken out, and rows shown after the held
/// ones (new rows, and held ones taken out and shown again).
#[derive(Clone, Debug)]
pub struct OverlayEffect<R> {
    /// Held rows shown changed, in their place.
    pub changed: HashMap<String, R>,
    /// Held rows taken out of their place (one shown again is in `appended`).
    pub removed: HashSet<String>,
    /// Rows shown after the held ones, in order.
    pub appended: IndexMap<String, R>,
}

impl<R> Default for OverlayEffect<R> {
    fn default() -> Self {
        Self {
            changed: HashMap::new(),
            removed: HashSet::new(),
            appended: IndexMap::new(),
        }
    }
}

impl<R: SyncRow> OverlayEffect<R> {
    pub fn of<'a>(
        rows: &IndexMap<String, R>,
        overlays: impl IntoIterator<Item = &'a RowOverlay<R>>,
    ) -> Self
    where
        R: 'a,
    {
        let mut e = Self::default();
        for o in overlays {
            match o {
                RowOverlay::Insert(row) => {
                    if let Some(real) = row.id().strip_prefix("tmp-") {
                        if e.has(rows, real) {
                            continue;
                        }
                    }
                    let id = row.id();
                    if let Some(at) = e.appended.get_mut(id) {
                        *at = row.clone();
                    } else if rows.contains_key(id) && !e.removed.contains(id) {
                        e.changed.insert(id.to_string(), row.clone());
                    } else {
                        e.appended.insert(id.to_string(), row.clone());
                    }
                }
                RowOverlay::Remove(id) => {
                    if e.appended.shift_remove(id).is_none()
                        && rows.contains_key(id)
                        && !e.removed.contains(id)
                    {
                        e.changed.remove(id);
                        e.removed.insert(id.clone());
                    }
                }
                RowOverlay::Patch { id, fields } => {
                    if let Some(row) = e.appended.get_mut(id) {
                        row.apply(fields);
                    } else if !e.removed.contains(id) {
                        if let Some(held) = rows.get(id) {
                            e.changed
                                .entry(id.clone())
                                .or_insert_with(|| held.clone())
                                .apply(fields);
                        }
                    }
                }
            }
        }
        e
    }
}

impl<R> OverlayEffect<R> {
    /// Whether a row is shown under `id`.
    fn has<Q>(&self, rows: &IndexMap<String, Q>, id: &str) -> bool {
        self.appended.contains_key(id) || (rows.contains_key(id) && !self.removed.contains(id))
    }

    pub fn is_empty(&self) -> bool {
        self.changed.is_empty() && self.removed.is_empty() && self.appended.is_empty()
    }

    /// The row shown under `id` (`rows`: the held rows this was worked out over).
    pub fn get<'a>(&'a self, rows: &'a IndexMap<String, R>, id: &str) -> Option<&'a R> {
        if let Some(row) = self.appended.get(id) {
            return Some(row);
        }
        if self.removed.contains(id) {
            return None;
        }
        self.changed.get(id).or_else(|| rows.get(id))
    }

    /// Every id the overlays change.
    pub fn ids(&self) -> impl Iterator<Item = &str> {
        self.changed
            .keys()
            .chain(self.removed.iter())
            .chain(self.appended.keys())
            .map(String::as_str)
    }

    /// The rows as shown, in order.
    pub fn shown<'a>(&'a self, rows: &'a IndexMap<String, R>) -> impl Iterator<Item = &'a R> {
        rows.iter()
            .filter(|(id, _)| !self.removed.contains(id.as_str()))
            .map(|(id, row)| self.changed.get(id).unwrap_or(row))
            .chain(self.appended.values())
    }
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
