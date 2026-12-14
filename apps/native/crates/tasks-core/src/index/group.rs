//! One index: rows filed under a key, in an order, kept per changed id (step 3 of the native perf
//! plan). Persistent maps (`imbl`), so the store updates one in place and a snapshot holds it for
//! a pointer copy.

use std::collections::HashMap;
use std::fmt::Debug;
use std::sync::Arc;

use crate::table::{RowId, Table};

use super::TableChanges;

/// Where one row goes: its key and its order within the key (`None`: the row isn't filed).
pub type Place<'a, O> = Option<(&'a str, O)>;

/// How an index files a table's rows.
pub trait Filing {
    type Row: RowId + PartialEq + Debug;
    type Order: Ord + Clone + Debug;
    /// Where `row` goes (`seq`: its place in the store's order).
    fn place(row: &Self::Row, seq: u64) -> Place<'_, Self::Order>;
}

/// One row with its order, as a rebuild gathers it.
type Filed<F> = (<F as Filing>::Order, Arc<<F as Filing>::Row>);

/// One key's rows, in order.
type Members<F> = imbl::OrdMap<<F as Filing>::Order, Arc<<F as Filing>::Row>>;

/// Rows filed by key, each key's in order.
pub struct Index<F: Filing> {
    by_key: imbl::HashMap<Arc<str>, Members<F>>,
    /// The table as last filed (a pointer copy): where a row went is where its old row placed it.
    filed: Table<F::Row>,
}

impl<F: Filing> Clone for Index<F> {
    fn clone(&self) -> Self {
        Self {
            by_key: self.by_key.clone(),
            filed: self.filed.clone(),
        }
    }
}

impl<F: Filing> Default for Index<F> {
    fn default() -> Self {
        Self {
            by_key: imbl::HashMap::new(),
            filed: Table::default(),
        }
    }
}

impl<F: Filing> Debug for Index<F> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_map()
            .entries(self.by_key.iter().map(|(k, rows)| {
                let ids: Vec<&str> = rows.values().map(|r| r.row_id()).collect();
                (k, ids)
            }))
            .finish()
    }
}

impl<F: Filing> PartialEq for Index<F> {
    /// The same rows under the same keys, in the same order (the order keys' `seq` part is the
    /// store's bookkeeping: only the order it makes counts).
    fn eq(&self, other: &Self) -> bool {
        self.by_key.len() == other.by_key.len()
            && self.by_key.iter().all(|(k, rows)| {
                other.by_key.get(k).is_some_and(|o| {
                    rows.len() == o.len()
                        && rows
                            .values()
                            .zip(o.values())
                            .all(|(a, b)| Arc::ptr_eq(a, b) || a == b)
                })
            })
    }
}

impl<F: Filing> Index<F> {
    /// Built from the whole table: the reference `apply` is tested against. Each key's rows are
    /// gathered and sorted first, and each key is made once (a first load files every row).
    pub fn rebuild(table: &Table<F::Row>) -> Self {
        let mut groups: HashMap<&str, Vec<Filed<F>>> = HashMap::new();
        for e in table.by_id().values() {
            if let Some((k, order)) = F::place(&e.row, e.seq) {
                groups.entry(k).or_default().push((order, e.row.clone()));
            }
        }
        let by_key = groups
            .into_iter()
            .map(|(key, mut rows)| {
                rows.sort_unstable_by(|a, b| a.0.cmp(&b.0));
                (Arc::from(key), rows.into_iter().collect::<Members<F>>())
            })
            .collect();
        Self {
            by_key,
            filed: table.clone(),
        }
    }

    /// Caught up with one table's changes (`None`: it didn't change).
    pub fn apply(&mut self, changes: Option<&TableChanges>, table: &Table<F::Row>) {
        let Some(ch) = changes else {
            return;
        };
        if ch.full {
            *self = Self::rebuild(table);
            return;
        }
        for id in ch.upserted.iter().chain(ch.removed.iter()) {
            self.refile(id, table);
        }
        self.filed = table.clone();
    }

    /// File `id` again: out of where its old row went, into where its new one goes.
    fn refile(&mut self, id: &str, table: &Table<F::Row>) {
        let old = self.filed.by_id().get(id);
        let new = table.by_id().get(id);
        let was = old.and_then(|e| F::place(&e.row, e.seq));
        let now = new.and_then(|e| F::place(&e.row, e.seq));
        if let Some((k, order)) = was.as_ref() {
            let same = now.as_ref().is_some_and(|(nk, no)| nk == k && no == order);
            let mut empty = false;
            if let Some(rows) = self.by_key.get_mut(*k) {
                match new.filter(|_| same) {
                    // Same place: only the row is new.
                    Some(e) => {
                        rows.insert(order.clone(), e.row.clone());
                    }
                    None => {
                        rows.remove(order);
                        empty = rows.is_empty();
                    }
                }
            }
            if empty {
                self.by_key.remove(*k);
            }
            if same {
                return;
            }
        }
        if let (Some((k, order)), Some(e)) = (now, new) {
            let key = self
                .by_key
                .get_key_value(k)
                .map_or_else(|| Arc::from(k), |(key, _)| key.clone());
            self.by_key
                .entry(key)
                .or_default()
                .insert(order, e.row.clone());
        }
    }

    /// The rows under `key`, in order.
    pub fn of(&self, key: &str) -> impl Iterator<Item = &Arc<F::Row>> + '_ {
        self.by_key
            .get(key)
            .into_iter()
            .flat_map(|rows| rows.values())
    }

    /// The rows under `key` ordered before `to`.
    pub fn before(&self, key: &str, to: &F::Order) -> impl Iterator<Item = &Arc<F::Row>> + '_ {
        let to = to.clone();
        self.by_key
            .get(key)
            .into_iter()
            .flat_map(move |rows| rows.range(..to.clone()).map(|(_, r)| r))
    }

    /// How many rows are under `key`.
    pub fn len_of(&self, key: &str) -> usize {
        self.by_key.get(key).map_or(0, |rows| rows.len())
    }

    /// Whether any row is under `key`.
    pub fn has(&self, key: &str) -> bool {
        self.by_key.contains_key(key)
    }

    /// Every key with rows.
    pub fn keys(&self) -> impl Iterator<Item = &Arc<str>> + '_ {
        self.by_key.keys()
    }
}
