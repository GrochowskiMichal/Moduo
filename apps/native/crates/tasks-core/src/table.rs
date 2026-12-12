//! A table as the snapshot hands it out (step 2b of the native perf plan): its rows in order as
//! shared `Arc<T>`, and the same rows by id in a persistent map (`imbl`), each with its place in
//! the store's own order (`seq`).
//!
//! Why this shape: every reader in `tasks-core`, `tasks-commands` and `tasks-ui` either walks a
//! table in order (a list, a board, a filter: a slice, `&[Arc<T>]`) or looks one row up by id (the
//! detail pane, a command, an index). The ordered list is a vector of pointers: publishing a new one
//! copies pointers, never a row. The by-id map is persistent, so the store updates it per changed id
//! and a snapshot holds it for a pointer copy. `seq` lets an index file rows in the table's order
//! without the list (it only grows for a new row; a row keeps it while it stays).
//!
//! The trap: two tables are the same when their rows are, in order. Their `Arc` (`rows()`) is the
//! identity the selectors and the views cache on.

use std::ops::Deref;
use std::sync::Arc;

use moduo_contracts::model::{
    AgentSession, Area, Bucket, ProjectStatus, Section, Tag, TagLink, Task, TaskCompletion,
    TaskQueueEntry, TaskRelation, TaskReminder, TaskSession, TaskWaitingEntry, Team,
};

/// An ordered list of shared rows: what the selectors take and hand back.
pub type Rows<T> = Arc<Vec<Arc<T>>>;

/// The rows of `items`, shared.
pub fn rows_of<T>(items: impl IntoIterator<Item = T>) -> Rows<T> {
    Arc::new(items.into_iter().map(Arc::new).collect())
}

/// A row's id: the key the store holds it under.
pub trait RowId {
    fn row_id(&self) -> &str;
}

macro_rules! row_id {
    ($($t:ty),* $(,)?) => {
        $(impl RowId for $t {
            fn row_id(&self) -> &str {
                &self.id
            }
        })*
    };
}

row_id!(
    Task,
    Bucket,
    Tag,
    TagLink,
    TaskRelation,
    ProjectStatus,
    Area,
    Section,
    Team,
    TaskQueueEntry,
    TaskCompletion,
    TaskSession,
    TaskReminder,
    TaskWaitingEntry,
    AgentSession,
);

/// One row by id: the row and its place in the store's order.
#[derive(Debug)]
pub struct Entry<T> {
    pub seq: u64,
    pub row: Arc<T>,
}

impl<T> Clone for Entry<T> {
    fn clone(&self) -> Self {
        Self {
            seq: self.seq,
            row: self.row.clone(),
        }
    }
}

/// Rows by id, persistent: a clone is a pointer copy.
pub type ById<T> = imbl::HashMap<Arc<str>, Entry<T>>;

/// A table: its rows in order and by id.
#[derive(Debug)]
pub struct Table<T> {
    rows: Rows<T>,
    by_id: ById<T>,
}

impl<T> Clone for Table<T> {
    fn clone(&self) -> Self {
        Self {
            rows: self.rows.clone(),
            by_id: self.by_id.clone(),
        }
    }
}

impl<T> Default for Table<T> {
    fn default() -> Self {
        Self {
            rows: Arc::new(Vec::new()),
            by_id: ById::new(),
        }
    }
}

impl<T> Table<T> {
    /// A table from its parts (the store's: `by_id` must hold exactly `rows`).
    pub fn from_parts(rows: Rows<T>, by_id: ById<T>) -> Self {
        Self { rows, by_id }
    }

    /// The ordered rows (their `Arc` is the table's identity).
    pub fn rows(&self) -> &Rows<T> {
        &self.rows
    }

    /// The rows by id.
    pub fn by_id(&self) -> &ById<T> {
        &self.by_id
    }

    /// The row under `id`.
    pub fn get(&self, id: &str) -> Option<&Arc<T>> {
        self.by_id.get(id).map(|e| &e.row)
    }

    /// The row's place in the store's order.
    pub fn seq(&self, id: &str) -> Option<u64> {
        self.by_id.get(id).map(|e| e.seq)
    }

    pub fn contains(&self, id: &str) -> bool {
        self.by_id.contains_key(id)
    }

    /// Whether both are the very same rows (no row compared).
    pub fn ptr_eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.rows, &other.rows)
    }
}

impl<T: RowId> Table<T> {
    /// A table of `rows` in this order (a test's, or a list built whole).
    pub fn of(rows: Rows<T>) -> Self {
        let by_id = rows
            .iter()
            .enumerate()
            .map(|(i, r)| {
                (
                    Arc::from(r.row_id()),
                    Entry {
                        seq: i as u64,
                        row: r.clone(),
                    },
                )
            })
            .collect();
        Self { rows, by_id }
    }
}

impl<T> Deref for Table<T> {
    type Target = [Arc<T>];

    fn deref(&self) -> &[Arc<T>] {
        &self.rows
    }
}

impl<T: PartialEq> PartialEq for Table<T> {
    /// The same rows in the same order (`seq` is the store's bookkeeping, not the table's).
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.rows, &other.rows) || same_rows(&self.rows, &other.rows)
    }
}

/// Two row lists hold equal rows in order (a shared row compares by pointer first).
pub fn same_rows<T: PartialEq>(a: &[Arc<T>], b: &[Arc<T>]) -> bool {
    a.len() == b.len()
        && a.iter()
            .zip(b)
            .all(|(x, y)| Arc::ptr_eq(x, y) || **x == **y)
}

impl<T: RowId> From<Vec<T>> for Table<T> {
    fn from(rows: Vec<T>) -> Self {
        Self::of(rows_of(rows))
    }
}

impl<T: RowId> From<Vec<Arc<T>>> for Table<T> {
    fn from(rows: Vec<Arc<T>>) -> Self {
        Self::of(Arc::new(rows))
    }
}

impl<T: RowId> From<Rows<T>> for Table<T> {
    fn from(rows: Rows<T>) -> Self {
        Self::of(rows)
    }
}

impl<T: RowId> FromIterator<T> for Table<T> {
    fn from_iter<I: IntoIterator<Item = T>>(iter: I) -> Self {
        Self::of(rows_of(iter))
    }
}

impl<T: RowId> FromIterator<Arc<T>> for Table<T> {
    fn from_iter<I: IntoIterator<Item = Arc<T>>>(iter: I) -> Self {
        Self::of(Arc::new(iter.into_iter().collect()))
    }
}
