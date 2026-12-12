//! One synced table (`collection.ts`): the rows the server sent with their delete marks
//! (`landing`), the writes shown over them (`overlay`), a delta cursor (`delta`) and what the
//! device copy keeps of it.
//!
//! A store composes its collections with one outbox (its order runs across tables) and one
//! device-copy record per person and workspace (`registry`). Tasks' store holds one collection
//! per table it syncs.

use std::cell::RefCell;
use std::collections::HashSet;
use std::future::Future;
use std::pin::Pin;
use std::rc::Rc;

use indexmap::IndexMap;

use crate::delta::{read_delta, DeltaPage, DeltaRead, DeltaSpec};
use crate::journal::{Journal, Note};
use crate::landing::{LandedRows, LandingRule, SyncRow};
use crate::overlay::{with_overlays, OverlayStack, RowOverlay};
use crate::stamps::MissingStamp;

/// A read stopped at its ceiling: what the UI must show ("showing N of M"), never a silent loss.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Truncation {
    /// User-facing plural noun for the collection ("tasks").
    pub scope: String,
    /// Rows the app is actually holding (= the cap).
    pub shown: usize,
    /// Total rows matching the query, or `None` when the count itself failed.
    pub total: Option<usize>,
}

/// One read of a table: live rows, ids deleted since, the newest stamp read.
#[derive(Clone, Debug, PartialEq)]
pub struct CollectionRead<R> {
    pub rows: Vec<R>,
    pub deleted: Vec<String>,
    pub max_updated_at: Option<String>,
    pub truncated: Option<Truncation>,
    /// The source answered with every live row (it can't read changes).
    pub whole: bool,
}

/// Read the table: live rows (`None`) or changes since a stamp.
pub type ReadFn<R, E> =
    Box<dyn FnMut(Option<String>) -> Pin<Box<dyn Future<Output = Result<CollectionRead<R>, E>>>>>;

pub struct CollectionOptions<R, E> {
    pub name: String,
    pub read: Option<ReadFn<R, E>>,
    /// A delta starts this far before its cursor.
    pub lag_ms: i64,
    /// A delta reads at most this many pages before it waits for the next one.
    pub max_pages: u32,
    /// Delete marks live this long.
    pub gone_ttl_ms: i64,
    /// How the cursor compares an unreadable stamp (default `Newer`).
    pub missing: Option<MissingStamp>,
}

/// Why a read of a collection failed.
#[derive(Debug, PartialEq)]
pub enum ReadError<E> {
    /// The collection was made without a reader.
    NoReader(String),
    Read(E),
}

/// What the device copy keeps of a collection.
#[derive(Clone, Debug, PartialEq)]
pub struct CollectionCopy<R> {
    pub rows: Vec<R>,
    pub cursor: Option<String>,
}

/// Rows changed since `take_touched` last ran.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Touched {
    /// Too many to name (a whole read, a restore).
    All,
    Ids(HashSet<String>),
}

pub struct SyncedCollection<R: SyncRow, E> {
    pub name: String,
    pub landed: LandedRows<R>,
    pub overlays: OverlayStack<RowOverlay<R>>,
    /// The newest server stamp a read of this table has seen ("": read, empty).
    pub cursor: Option<String>,
    pub truncated: Option<Truncation>,
    /// Bumped by every change to the rows or their overlays (a cache key for views elsewhere).
    pub revision: u64,
    shown: Option<Rc<Vec<R>>>,
    /// What the shown rows did since `take_journal` (the snapshot's reader).
    journal: Journal,
    /// What the held rows did since `take_touched` (the device copy's writer).
    copy: Journal,
    // Shared, never taken out: a read whose future is dropped (a timeout, a cancelled task) must
    // not leave the collection without a reader.
    read: Option<Rc<RefCell<ReadFn<R, E>>>>,
    lag_ms: i64,
    max_pages: u32,
    missing: MissingStamp,
}

impl<R: SyncRow, E> SyncedCollection<R, E> {
    pub fn new(opts: CollectionOptions<R, E>) -> Self {
        Self {
            landed: LandedRows::new(opts.gone_ttl_ms),
            overlays: OverlayStack::new(),
            cursor: None,
            truncated: None,
            revision: 0,
            shown: None,
            journal: Journal::default(),
            copy: Journal::default(),
            read: opts.read.map(|r| Rc::new(RefCell::new(r))),
            lag_ms: opts.lag_ms,
            max_pages: opts.max_pages,
            missing: opts.missing.unwrap_or(MissingStamp::Newer),
            name: opts.name,
        }
    }

    pub fn rows(&self) -> &IndexMap<String, R> {
        &self.landed.rows
    }

    /// The rows as shown (overlays on top); the same `Rc` until something changes.
    pub fn view(&mut self) -> Rc<Vec<R>> {
        self.shown
            .get_or_insert_with(|| {
                let shown = if self.overlays.is_empty() {
                    self.landed.rows.values().cloned().collect()
                } else {
                    with_overlays(&self.landed.rows, &self.overlays.list())
                };
                Rc::new(shown)
            })
            .clone()
    }

    /// Something changed the rows or their overlays: the next view is built afresh.
    pub fn invalidate(&mut self) {
        self.shown = None;
        self.revision += 1;
    }

    // ── Landing ───────────────────────────────────────────────────────────────

    /// The ids whose held rows changed since the last call, `All` when the next write must be
    /// whole (`mark_unwritten`), `None` when none did; then starts over. A whole read names its
    /// changed rows: a row that landed equal to the one held isn't one.
    pub fn take_touched(&mut self) -> Option<Touched> {
        let j = std::mem::take(&mut self.copy);
        if j.full {
            return Some(Touched::All);
        }
        let mut ids = j.upserted;
        ids.extend(j.removed);
        (!ids.is_empty()).then_some(Touched::Ids(ids))
    }

    /// The device copy may lack what was written (a failed write, a copy that wasn't read): the
    /// next write is whole.
    pub fn mark_unwritten(&mut self) {
        self.copy.full = true;
    }

    /// What the shown rows did since the last call (overlays included); then starts over. A
    /// whole read, a restore or a replaced slice is `full`, its ids exact all the same.
    pub fn take_journal(&mut self) -> Journal {
        std::mem::take(&mut self.journal)
    }

    pub fn apply_rows(&mut self, rows: &[R], rule: LandingRule, read_started_at: Option<i64>) {
        self.land(rows.iter().cloned(), rule, read_started_at);
    }

    /// `apply_rows` with the rows moved in.
    pub fn land(
        &mut self,
        rows: impl IntoIterator<Item = R>,
        rule: LandingRule,
        read_started_at: Option<i64>,
    ) {
        let mut note = (&mut self.journal, &mut self.copy);
        if self.landed.land(rows, rule, read_started_at, &mut note) {
            self.invalidate();
        }
    }

    pub fn apply_whole(&mut self, rows: &[R], started_at: i64, truncated: Option<Truncation>) {
        self.land_whole(rows.to_vec(), &[] as &[String], started_at, truncated);
    }

    /// `apply_whole` with the rows moved in; `kept`: held ids the read holds too (`LandedRows::land_whole`).
    pub fn land_whole(
        &mut self,
        rows: Vec<R>,
        kept: &[impl AsRef<str>],
        started_at: i64,
        truncated: Option<Truncation>,
    ) {
        let complete = truncated.is_none();
        let mut note = (&mut self.journal, &mut self.copy);
        self.landed
            .land_whole(rows, kept, started_at, complete, &mut note);
        self.truncated = truncated;
        self.journal.full = true;
        self.invalidate();
    }

    pub fn forget(&mut self, ids: &[impl AsRef<str>], read_started_at: Option<i64>) {
        let mut note = (&mut self.journal, &mut self.copy);
        if self.landed.forget_noted(ids, read_started_at, &mut note) {
            self.invalidate();
        }
    }

    pub fn replace_slice(&mut self, in_slice: impl Fn(&R) -> bool, rows: &[R]) {
        let mut note = (&mut self.journal, &mut self.copy);
        self.landed.replace_slice_noted(in_slice, rows, &mut note);
        self.journal.full = true;
        self.invalidate();
    }

    pub fn patch(&mut self, id: &str, fields: &R::Fields) -> bool {
        let done = self.landed.patch(id, fields);
        if done {
            (&mut self.journal, &mut self.copy).upserted(id);
            self.invalidate();
        }
        done
    }

    // ── Overlays ──────────────────────────────────────────────────────────────

    fn note_overlay(&mut self, overlay: &RowOverlay<R>) {
        self.journal.overlays = true;
        match overlay {
            RowOverlay::Patch { id, .. } => self.journal.upserted(id),
            RowOverlay::Insert(row) => self.journal.upserted(row.id()),
            RowOverlay::Remove(id) => self.journal.removed(id),
        }
    }

    pub fn show(&mut self, op: u64, overlay: RowOverlay<R>) {
        self.note_overlay(&overlay);
        self.overlays.add(op, overlay);
        self.invalidate();
    }

    /// Take op `op`'s overlays away (a refusal, or its answer landed).
    pub fn drop_op(&mut self, op: u64) {
        let gone = self.overlays.drop(op);
        if !gone.is_empty() {
            for overlay in &gone {
                self.note_overlay(overlay);
            }
            self.invalidate();
        }
    }

    // ── Reading the server ────────────────────────────────────────────────────

    fn reader(&self) -> Result<Rc<RefCell<ReadFn<R, E>>>, ReadError<E>> {
        self.read
            .clone()
            .ok_or_else(|| ReadError::NoReader(format!("{} has no reader.", self.name)))
    }

    /// Its live rows, whole (a first load, or a table without stamps).
    pub async fn read_whole(&mut self, started_at: i64) -> Result<CollectionRead<R>, ReadError<E>> {
        let read = self.reader()?;
        let answer = (read.borrow_mut())(None);
        let res = answer.await;
        let res = res.map_err(ReadError::Read)?;
        self.apply_whole(&res.rows, started_at, res.truncated.clone());
        Ok(res)
    }

    /// What changed since the cursor, from the lookback, page after page until a page isn't cut
    /// at its ceiling. A source that can't read changes answers whole. A table never read reads
    /// its live rows (and answers `None`). A failed page stops the read; the cursor keeps what
    /// the pages before it read.
    pub async fn read_changes(
        &mut self,
        started_at: i64,
    ) -> Result<Option<DeltaRead>, ReadError<E>> {
        self.landed.prune();
        let Some(cursor) = self.cursor.clone().filter(|c| !c.is_empty()) else {
            // Never had a row: its live rows ("" keeps an empty table's place).
            let res = self.read_whole(started_at).await?;
            if let Some(max) = res.max_updated_at {
                self.cursor = Some(max);
            }
            return Ok(None);
        };
        let read = self.reader()?;
        let error: RefCell<Option<E>> = RefCell::new(None);
        let spec = DeltaSpec {
            cursor,
            lag_ms: self.lag_ms,
            max_pages: self.max_pages,
            missing: self.missing,
        };
        let me = RefCell::new(&mut *self);
        let out = read_delta(
            spec,
            |since, prev: Option<DeltaPage<CollectionRead<R>>>| {
                // A delta past its ceiling reads on from where it stopped.
                let from = match prev {
                    Some(prev) => prev.page.max_updated_at,
                    None => Some(since),
                };
                let answer = (read.borrow_mut())(from);
                let error = &error;
                async move {
                    match answer.await {
                        Ok(res) => Some(to_page(res)),
                        Err(e) => {
                            *error.borrow_mut() = Some(e);
                            None
                        }
                    }
                }
            },
            |res: &CollectionRead<R>| {
                let mut me = me.borrow_mut();
                if res.whole {
                    me.apply_whole(&res.rows, started_at, res.truncated.clone());
                    return;
                }
                me.apply_rows(&res.rows, LandingRule::Answer, Some(started_at));
                me.forget(&res.deleted, Some(started_at));
            },
            |cursor| me.borrow_mut().cursor = Some(cursor.to_string()),
        )
        .await;
        match error.into_inner() {
            Some(e) => Err(ReadError::Read(e)),
            None => Ok(Some(out)),
        }
    }

    // ── The device copy ───────────────────────────────────────────────────────

    pub fn to_copy(&self) -> CollectionCopy<R> {
        CollectionCopy {
            rows: self.landed.rows.values().cloned().collect(),
            cursor: self.cursor.clone(),
        }
    }

    /// Rows from the device copy (a live change that landed first is newer: it stays). The copy
    /// holds them already: only the snapshot's journal hears of them.
    pub fn restore(&mut self, copy: CollectionCopy<R>) {
        self.landed.restore_noted(copy.rows, &mut self.journal);
        if self.cursor.is_none() {
            self.cursor = copy.cursor;
        }
        self.journal.full = true;
        self.invalidate();
    }
}

fn to_page<R>(res: CollectionRead<R>) -> DeltaPage<CollectionRead<R>> {
    DeltaPage {
        newest: res.max_updated_at.clone(),
        // A whole answer has nothing after it; a cut one without a stamp can't go on.
        more: !res.whole && res.truncated.is_some() && res.max_updated_at.is_some(),
        page: res,
    }
}
