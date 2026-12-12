//! One table's rows converted once (step 2 of the native perf plan): each held row's typed model
//! by id, redone only for the ids the collection's journal names, with the overlays' rows
//! converted apart (they are few). The snapshot's lists are assembled from here: no row's JSON is
//! copied or converted again because another row changed.
//!
//! The pool stays on the store's thread (a plain `HashMap`); what the snapshot carries is built
//! from it per changed id (`lists.rs`: persistent maps, so publishing is a pointer copy).
//!
//! Each held id also keeps its place in the held rows' order (`seq`): it only grows for a new
//! row, a row keeps it while it stays, so an index can file rows in the table's order per id.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use moduo_tasks_core::table::Entry;

use indexmap::IndexMap;
use moduo_sync_kernel::overlay::OverlayEffect;
use serde_json::Value;

use super::{Row, Table};

/// Reads one row as the model (`None`: it doesn't read and isn't shown).
pub(super) type Convert<'a, T> = &'a dyn Fn(&Value) -> Option<T>;

/// What one sync of a pool changed in its shown rows.
#[derive(Debug, Default)]
pub(super) struct Synced {
    /// Rebuilt, or read whole: whoever can't follow the ids rebuilds.
    pub full: bool,
    /// Ids shown with a new row; `true`: one was shown under it before.
    pub upserted: Vec<(String, bool)>,
    /// Ids no longer shown.
    pub removed: Vec<String>,
    /// A shown row may have changed its place (it went and came back, or the overlays' new rows
    /// changed): the list is compared whole before it counts as changed.
    pub moved: bool,
}

impl Synced {
    pub fn changed(&self) -> bool {
        self.full || self.moved || !self.upserted.is_empty() || !self.removed.is_empty()
    }
}

/// The overlays' effect, converted.
struct Shown<T> {
    changed: HashMap<String, Option<Arc<T>>>,
    removed: HashSet<String>,
    appended: Vec<(String, Option<Arc<T>>)>,
}

impl<T> Default for Shown<T> {
    fn default() -> Self {
        Self {
            changed: HashMap::new(),
            removed: HashSet::new(),
            appended: Vec::new(),
        }
    }
}

impl<T> Shown<T> {
    fn of(effect: OverlayEffect<Row>, convert: Convert<'_, T>) -> Self {
        let typed = |row: &Row| convert(&row.0).map(Arc::new);
        Self {
            changed: effect
                .changed
                .iter()
                .map(|(id, row)| (id.clone(), typed(row)))
                .collect(),
            removed: effect.removed,
            appended: effect
                .appended
                .iter()
                .map(|(id, row)| (id.clone(), typed(row)))
                .collect(),
        }
    }

    fn is_empty(&self) -> bool {
        self.changed.is_empty() && self.removed.is_empty() && self.appended.is_empty()
    }

    /// Keeps `old`'s `Arc` for each row that converted the same again, so a row is one shared
    /// value until it changes (the snapshot's lists and by-id maps hold the same pointers).
    fn keeping(mut self, old: &Shown<T>) -> Self
    where
        T: PartialEq,
    {
        let same = |row: &mut Option<Arc<T>>, was: Option<&Arc<T>>| {
            if let (Some(r), Some(w)) = (row.as_ref(), was) {
                if **r == **w {
                    *row = Some(w.clone());
                }
            }
        };
        for (id, row) in self.changed.iter_mut() {
            same(row, old.changed.get(id).and_then(Option::as_ref));
        }
        for (id, row) in self.appended.iter_mut() {
            let was = old.appended.iter().find(|(a, _)| a == id);
            same(row, was.and_then(|(_, r)| r.as_ref()));
        }
        self
    }

    fn ids(&self) -> impl Iterator<Item = &String> {
        self.changed
            .keys()
            .chain(self.removed.iter())
            .chain(self.appended.iter().map(|(id, _)| id))
    }
}

/// The overlays' new rows show after every held row: their `seq` starts here.
const APPENDED: u64 = 1 << 62;

/// One table's converted rows.
pub(super) struct Pool<T> {
    /// Each held row that reads, by id.
    held: HashMap<String, Arc<T>>,
    shown: Shown<T>,
    /// The collection's revision last synced (`None`: never, or its table went).
    rev: Option<u64>,
    /// Each held id's place in the held rows' order (rows that don't read too).
    seq: HashMap<String, u64>,
    /// The next new row's `seq`.
    next: u64,
}

impl<T> Default for Pool<T> {
    fn default() -> Self {
        Self {
            held: HashMap::new(),
            shown: Shown::default(),
            rev: None,
            seq: HashMap::new(),
            next: 0,
        }
    }
}

impl<T: PartialEq> Pool<T> {
    /// The row shown under `id`.
    pub fn get(&self, id: &str) -> Option<&Arc<T>> {
        if let Some((_, row)) = self.shown.appended.iter().find(|(a, _)| a == id) {
            return row.as_ref();
        }
        if self.shown.removed.contains(id) {
            return None;
        }
        match self.shown.changed.get(id) {
            Some(row) => row.as_ref(),
            None => self.held.get(id),
        }
    }

    /// The shown row under `id` and its place in the shown order.
    pub fn entry(&self, id: &str) -> Option<Entry<T>> {
        let row = self.get(id)?.clone();
        let seq = match self.shown.appended.iter().position(|(a, _)| a == id) {
            Some(i) => APPENDED + i as u64,
            None => *self.seq.get(id)?,
        };
        Some(Entry { seq, row })
    }

    /// Number every held row again, in order, keeping a row's `seq` while the order allows (a
    /// whole read that changed nothing keeps every one).
    fn renumber(&mut self, rows: &IndexMap<String, Row>) {
        let mut seq = HashMap::with_capacity(rows.len());
        let mut last: Option<u64> = None;
        for id in rows.keys() {
            let floor = last.map_or(0, |l| l + 1);
            let s = self
                .seq
                .get(id)
                .copied()
                .filter(|&o| o >= floor)
                .unwrap_or(floor);
            seq.insert(id.clone(), s);
            last = Some(s);
        }
        self.next = self.next.max(last.map_or(0, |l| l + 1));
        self.seq = seq;
    }

    /// Number the rows a journal names: a new one goes last, as the held rows put it; one gone
    /// leaves. One that went and came back is last in the held rows too, so it takes a fresh
    /// number even while an overlay hides it (the caller also numbers every row again when
    /// it is held).
    fn number(
        &mut self,
        journal: &moduo_sync_kernel::journal::Journal,
        rows: &IndexMap<String, Row>,
    ) {
        for id in journal.removed.iter() {
            if journal.upserted.contains(id) {
                self.seq.remove(id.as_str());
            }
        }
        let mut fresh: Vec<(usize, &str)> = Vec::new();
        for id in journal.ids() {
            match rows.get_index_of(id) {
                Some(at) => {
                    if !self.seq.contains_key(id) {
                        fresh.push((at, id));
                    }
                }
                None => {
                    self.seq.remove(id);
                }
            }
        }
        fresh.sort_unstable();
        for (_, id) in fresh {
            self.seq.insert(id.to_string(), self.next);
            self.next += 1;
        }
    }

    /// Catch up with the table (`None`: its table went, as after a dispose). `None` back: nothing
    /// shown changed.
    pub fn sync(&mut self, table: Option<&mut Table>, convert: Convert<'_, T>) -> Option<Synced> {
        let Some(table) = table else {
            // Never synced: nothing to take away.
            self.rev.take()?;
            self.held.clear();
            self.seq.clear();
            self.shown = Shown::default();
            return Some(Synced {
                full: true,
                ..Synced::default()
            });
        };
        if self.rev == Some(table.revision) {
            return None;
        }
        let journal = table.take_journal();
        let first = self.rev.is_none();
        self.rev = Some(table.revision);
        let rows = &table.landed.rows;
        if first || journal.full {
            self.renumber(rows);
            // Read whole: whoever reads this rebuilds, so no per-id diff is worked out. The rows it
            // didn't change keep their converted model (and its `Arc`).
            let ids = journal.upserted.len() + journal.removed.len();
            if first || self.held.is_empty() || ids * 2 > rows.len() {
                let mut old = std::mem::take(&mut self.held);
                self.held = rows
                    .iter()
                    .filter_map(|(id, r)| {
                        let row = convert(&r.0)?;
                        let kept = old.remove(id).filter(|o| **o == row);
                        Some((id.clone(), kept.unwrap_or_else(|| Arc::new(row))))
                    })
                    .collect();
            } else {
                self.reconvert(&journal, rows, convert);
            }
            self.shown = Self::overlaid(table, convert).keeping(&self.shown);
            return Some(Synced {
                full: true,
                ..Synced::default()
            });
        }
        // Every id whose shown row may have changed: the journal's, and the overlays' before and
        // after (an overlay's row turns with the held row under it).
        let mut ids: HashSet<&str> = journal.ids().collect();
        ids.extend(self.shown.ids().map(String::as_str));
        let before: Vec<(String, Option<Arc<T>>)> = ids
            .into_iter()
            .map(|id| (id.to_string(), self.get(id).cloned()))
            .collect();
        self.reconvert(&journal, rows, convert);
        self.number(&journal, rows);
        let mut out = Synced {
            full: journal.full,
            ..Synced::default()
        };
        if journal.overlays || !table.overlays.is_empty() || !self.shown.is_empty() {
            let old: Vec<String> = self
                .shown
                .appended
                .iter()
                .map(|(id, _)| id.clone())
                .collect();
            self.shown = Self::overlaid(table, convert).keeping(&self.shown);
            out.moved = !old.iter().eq(self.shown.appended.iter().map(|(id, _)| id));
        }
        for (id, old) in before {
            match (old, self.get(&id)) {
                (None, None) => {}
                (Some(a), Some(b)) => {
                    if !Arc::ptr_eq(&a, b) && *a != **b {
                        out.upserted.push((id, true));
                    }
                }
                (None, Some(_)) => out.upserted.push((id, false)),
                (Some(_), None) => out.removed.push(id),
            }
        }
        // A held row that went and came back is at the end now, shown or hidden.
        if journal
            .removed
            .iter()
            .any(|id| journal.upserted.contains(id) && rows.contains_key(id.as_str()))
        {
            out.moved = true;
        }
        if out.moved {
            self.renumber(rows);
        }
        Some(out)
    }

    /// Convert again the rows the journal names (one gone leaves the pool).
    fn reconvert(
        &mut self,
        journal: &moduo_sync_kernel::journal::Journal,
        rows: &IndexMap<String, Row>,
        convert: Convert<'_, T>,
    ) {
        for id in journal.ids() {
            match rows.get(id).and_then(|r| convert(&r.0)) {
                Some(row) => {
                    if self.held.get(id).is_none_or(|old| **old != row) {
                        self.held.insert(id.to_string(), Arc::new(row));
                    }
                }
                None => {
                    self.held.remove(id);
                }
            }
        }
    }

    fn overlaid(table: &Table, convert: Convert<'_, T>) -> Shown<T> {
        if table.overlays.is_empty() {
            return Shown::default();
        }
        Shown::of(
            OverlayEffect::of(&table.landed.rows, table.overlays.iter()),
            convert,
        )
    }

    /// Each shown row in order (`rows`: the table's held rows, as last synced).
    pub fn each<'a>(&'a self, rows: &'a IndexMap<String, Row>, mut f: impl FnMut(&'a Arc<T>)) {
        if self.shown.is_empty() {
            for id in rows.keys() {
                if let Some(row) = self.held.get(id) {
                    f(row);
                }
            }
            return;
        }
        for id in rows.keys() {
            if self.shown.removed.contains(id) {
                continue;
            }
            match self.shown.changed.get(id) {
                Some(row) => {
                    if let Some(row) = row {
                        f(row);
                    }
                }
                None => {
                    if let Some(row) = self.held.get(id) {
                        f(row);
                    }
                }
            }
        }
        for (_, row) in &self.shown.appended {
            if let Some(row) = row {
                f(row);
            }
        }
    }

    /// The shown rows as one list, in order.
    pub fn list(&self, rows: &IndexMap<String, Row>) -> Vec<T>
    where
        T: Clone,
    {
        let mut out = Vec::with_capacity(rows.len() + self.shown.appended.len());
        self.each(rows, |row| out.push(T::clone(row)));
        out
    }
}
