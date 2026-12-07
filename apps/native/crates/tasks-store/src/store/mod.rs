//! The Tasks store (NT-6, `apps/app/src/lib/sync/store.ts`): one per person and workspace. It
//! hydrates from the device copy, reads the server in two phases or by delta, checks access, and
//! publishes an immutable `Arc<Snapshot>` on a watch channel. Realtime (NT-7) comes in through
//! `on_live`; the writes (NT-8: overlays, the outbox, ordered status writes) are `writes`.
//!
//! The traps this file exists for:
//!   - **Nothing runs on its own.** No GPUI and no executor here: `run` does what a hold, a feed
//!     change or a check asked for, and the caller (the app's executor, a test) drives it. A
//!     `RefCell` borrow is never held across an await, so Realtime can land mid-read.
//!   - **The copy goes in first** (`hydrate`): a read that lands before it would be overwritten by
//!     an older copy's flags.
//!   - **Nothing is written after a wipe** (`dispose` with `persist: false`): a sign-out's copy
//!     must not come back from a write already queued.
//!
//! Split by concern to keep each file small: `sync` (the reads), `access` (the check, the grant
//! feed and search), `snapshot`, `server`, `writes` and `status_order`.

mod access;
mod flush;
mod server;
mod snapshot;
pub mod status_order;
mod sync;
mod writes;

use std::cell::{Cell, RefCell};
use std::collections::{BTreeSet, HashMap};
use std::rc::Rc;
use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_sync_kernel::collection::{
    CollectionCopy, CollectionOptions, SyncedCollection, Touched, Truncation,
};
use moduo_sync_kernel::landing::{now_ms, LandedRows, LandingRule, SyncRow};
use moduo_sync_kernel::registry::{refcount, DisposeOpts, Hold, Holds, RegisteredStore};
use moduo_sync_kernel::stamps::is_newer;
use serde_json::{Map, Value};
use tokio::sync::watch;

pub use server::{ServerError, StatusOp, TasksServer};
pub use snapshot::Snapshot;
pub use writes::{
    new_entry_id, Answers, Created, OutboxEntry, Overlay, PendingWrite, Refusal, Sent, StatusInput,
};

use crate::device_copy::{
    CopyMeta, CopyRow, CopyWrite, DeviceCopies, TableWrite, Throttle, COPY_VERSION,
};
use crate::live::TasksLiveEvent;
use crate::reads::SyncTable;

/// The store's timing (`StoreTiming`, :337-367).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Timing {
    /// A delta read starts this far before its cursor: a save that committed late is still read.
    pub lag_ms: i64,
    /// Coming back to the window reads at most this often.
    pub throttle_ms: i64,
    /// The device copy is written this long after the first change since the last write.
    pub persist_ms: i64,
    /// While offline, the server is tried again this often. The store schedules no retry itself:
    /// the caller's timer (NT-7) calls `sync_now` this long after a read that left it offline.
    pub retry_ms: i64,
    /// A delete keeps a row out of older reads this long.
    pub gone_ttl_ms: i64,
    /// The access check (rows you can no longer see) runs at most this often.
    pub access_check_ms: i64,
    /// Everything is read whole again at least this often: a delta never re-reads a row the
    /// server changed without a new stamp (a backfill with triggers off).
    pub full_read_ms: i64,
    /// Grant feed changes that arrive together are handled once, after this. The caller's timer
    /// (NT-7) waits it out before calling `run`; the store never sleeps.
    pub access_debounce_ms: i64,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            lag_ms: 5 * 60_000,
            throttle_ms: 5_000,
            persist_ms: 800,
            retry_ms: 20_000,
            gone_ttl_ms: 60_000,
            access_check_ms: 10 * 60_000,
            full_read_ms: 24 * 60 * 60_000,
            access_debounce_ms: 400,
        }
    }
}

/// Local milliseconds (tests move it).
pub type Clock = Rc<dyn Fn() -> i64>;

pub struct StoreOptions {
    /// `None`: no device copy (nothing is read or written).
    pub copies: Option<Rc<DeviceCopies>>,
    pub timing: Timing,
    /// The person's time zone: a task's due day is read in it.
    pub tz: TimeZone,
    pub clock: Option<Clock>,
}

/// A change that came live (NT-7 feeds it).
#[derive(Clone, Debug, PartialEq)]
pub enum LiveChange {
    /// A row, as the server sent it (a soft-deleted one removes the held row).
    Upsert(Value),
    /// A hard delete.
    Delete(String),
}

/// One synced row, as the server sent it (snake_case JSON). Mapped to the model in the snapshot.
#[derive(Clone, Debug, PartialEq)]
pub struct Row(pub Value);

impl SyncRow for Row {
    type Fields = Map<String, Value>;

    fn id(&self) -> &str {
        self.0.get("id").and_then(Value::as_str).unwrap_or("")
    }

    fn updated_at(&self) -> Option<&str> {
        self.0.get("updated_at").and_then(Value::as_str)
    }

    fn deleted_at(&self) -> Option<&str> {
        self.0
            .get("deleted_at")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
    }

    fn apply(&mut self, fields: &Self::Fields) {
        if let Some(row) = self.0.as_object_mut() {
            row.extend(fields.iter().map(|(k, v)| (k.clone(), v.clone())));
        }
    }
}

pub(crate) type Table = SyncedCollection<Row, ()>;

/// Every table the store keeps, in read order (`SYNC_TABLES`, :252-284). `delta`: read as
/// changes since a cursor, else whole; phase 2 waits for the open tasks to show.
pub(crate) struct TableSpec {
    pub table: SyncTable,
    pub delta: bool,
    pub phase: u8,
}

const fn spec(table: SyncTable, delta: bool, phase: u8) -> TableSpec {
    TableSpec {
        table,
        delta,
        phase,
    }
}

pub(crate) const SYNC_TABLES: [TableSpec; 19] = [
    // Read whole every time: small, and what you see of them moves with sharing (no stamp).
    spec(SyncTable::Buckets, false, 1),
    spec(SyncTable::Areas, false, 1),
    spec(SyncTable::Teams, false, 1),
    spec(SyncTable::TeamMembers, false, 1),
    spec(SyncTable::Views, false, 1),
    // Hard deletes: stamped and tombstoned (TV-D11b); an older database answers whole.
    spec(SyncTable::Queue, true, 1),
    spec(SyncTable::TagLinks, true, 1),
    spec(SyncTable::Relations, true, 1),
    spec(SyncTable::Statuses, true, 1),
    spec(SyncTable::Sections, true, 1),
    spec(SyncTable::Tasks, true, 1),
    spec(SyncTable::Tags, true, 1),
    spec(SyncTable::Completions, true, 2),
    spec(SyncTable::Comments, true, 2),
    spec(SyncTable::Sessions, true, 2),
    spec(SyncTable::Reminders, true, 2),
    spec(SyncTable::Waiting, true, 2),
    spec(SyncTable::AgentSessions, true, 2),
    spec(SyncTable::Attachments, true, 2),
];

/// Tables whose rows belong to one task: they go with it (`TASK_ROWS`), with the column that
/// names it.
pub(crate) const TASK_ROWS: [(SyncTable, &str); 7] = [
    (SyncTable::Comments, "entity_id"),
    (SyncTable::Completions, "task_id"),
    (SyncTable::Sessions, "task_id"),
    (SyncTable::Reminders, "task_id"),
    (SyncTable::Waiting, "task_id"),
    (SyncTable::AgentSessions, "task_id"),
    (SyncTable::Attachments, "entity_id"),
];

/// What the store holds and knows. Borrowed briefly, never across an await.
#[derive(Default)]
pub(crate) struct Inner {
    pub tables: HashMap<SyncTable, Table>,
    pub loaded: bool,
    pub error: Option<String>,
    pub sync_error: Option<String>,
    pub from_cache: bool,
    pub rest_loaded: bool,
    /// When everything was last read whole (0: never).
    pub full_read_at: i64,
    pub offline: bool,
    pub reached_server: bool,
    /// When rows you can no longer see were last dropped (0: not this session).
    pub access_checked_at: i64,
    pub access_checking: bool,
    /// A check was asked for while one ran, or by a read: `run` runs it.
    pub access_check_due: bool,
    /// The grant feed's cursor (`None`: not read this session; "": read, empty).
    pub access_cursor: Option<String>,
    /// The feed's newest stamp when the session began.
    pub access_start: Option<String>,
    /// Feed rows already handled (a read re-reads its lookback), with their stamps.
    pub access_seen: HashMap<String, String>,
    /// What the feed asked for, handled together.
    pub access_full: bool,
    pub access_tasks: BTreeSet<String>,
    /// The last whole read of projects added or dropped one.
    pub projects_changed: bool,
    pub syncing: bool,
    pub again: bool,
    pub disposed: bool,
    pub wiped: bool,
    pub erased: bool,
    pub persist: Throttle,
    pub writes: Vec<CopyWrite>,
    lists: snapshot::Lists,
}

pub struct Store<S> {
    server: S,
    user_id: String,
    workspace_id: String,
    copies: Option<Rc<DeviceCopies>>,
    timing: Timing,
    tz: TimeZone,
    clock: Option<Clock>,
    holds: Holds,
    /// The first hold asked for a read.
    open_wanted: Rc<Cell<bool>>,
    /// The last hold went: the copy is written.
    stop_wanted: Rc<Cell<bool>>,
    /// Realtime asked for a read (a rejoin, a project change): the next `run` makes it.
    live_sync_wanted: Cell<bool>,
    /// The device copy went in (`store.ts` `hydrated ??= this.hydrate()`): every read awaits it.
    hydrated: tokio::sync::OnceCell<()>,
    /// Reads started, and the last one done (`u64::MAX`: stopped), so `sync_now` can wait for
    /// the follow-up read it asked for.
    pub(crate) sync_started: Cell<u64>,
    pub(crate) sync_done: watch::Sender<u64>,
    inner: RefCell<Inner>,
    writes: writes::Writes,
    tx: watch::Sender<Arc<Snapshot>>,
}

impl<S: TasksServer> Store<S> {
    pub fn new(server: S, user_id: &str, workspace_id: &str, opts: StoreOptions) -> Self {
        let open_wanted = Rc::new(Cell::new(false));
        let stop_wanted = Rc::new(Cell::new(false));
        let (open, stop) = (open_wanted.clone(), stop_wanted.clone());
        let holds = refcount(move || open.set(true), move || stop.set(true));
        let mut inner = Inner {
            persist: Throttle::new(opts.timing.persist_ms),
            ..Inner::default()
        };
        for t in &SYNC_TABLES {
            let mut table = Table::new(CollectionOptions {
                name: t.table.source().table.into(),
                read: None,
                lag_ms: opts.timing.lag_ms,
                max_pages: sync::DELTA_ROUNDS,
                gone_ttl_ms: opts.timing.gone_ttl_ms,
                missing: None,
            });
            if let Some(clock) = &opts.clock {
                let clock = clock.clone();
                table.landed =
                    LandedRows::new(opts.timing.gone_ttl_ms).with_clock(Box::new(move || clock()));
            }
            inner.tables.insert(t.table, table);
        }
        let base = Snapshot {
            workspace_id: workspace_id.into(),
            user_id: user_id.into(),
            ..Snapshot::default()
        };
        let (tx, _) = watch::channel(Arc::new(base));
        let store = Self {
            server,
            user_id: user_id.into(),
            workspace_id: workspace_id.into(),
            copies: opts.copies,
            timing: opts.timing,
            tz: opts.tz,
            clock: opts.clock,
            holds,
            open_wanted,
            stop_wanted,
            live_sync_wanted: Cell::new(false),
            hydrated: tokio::sync::OnceCell::new(),
            sync_started: Cell::new(0),
            sync_done: watch::channel(0).0,
            inner: RefCell::new(inner),
            writes: writes::Writes::new(opts.timing.retry_ms),
            tx,
        };
        store.changed();
        store
    }

    fn now(&self) -> i64 {
        self.clock.as_ref().map_or_else(now_ms, |c| c())
    }

    // ── Readers ───────────────────────────────────────────────────────────────

    /// What every reader gets; the same `Arc` until the next change.
    pub fn snapshot(&self) -> Arc<Snapshot> {
        self.tx.borrow().clone()
    }

    /// Every new snapshot, as it is published.
    pub fn subscribe(&self) -> watch::Receiver<Arc<Snapshot>> {
        self.tx.subscribe()
    }

    /// Resolves once the first answer is in (the device copy or the server), or the store stopped.
    pub async fn when_loaded(&self) {
        let mut rx = self.tx.subscribe();
        let disposed = || self.inner.borrow().disposed;
        if disposed() {
            return;
        }
        // `dispose` publishes a snapshot too: a waiter lets go then.
        let _ = rx
            .wait_for(|s| s.loaded || s.error.is_some() || disposed())
            .await;
    }

    /// The server it reads and writes (the commands send a drop's status op through it, in turn).
    pub fn server(&self) -> &S {
        &self.server
    }

    pub fn is_disposed(&self) -> bool {
        self.inner.borrow().disposed
    }

    /// Whether a table holds a row (`None`: the store was disposed, it holds no tables).
    pub fn collection_has(&self, table: SyncTable, id: &str) -> Option<bool> {
        self.inner
            .borrow()
            .tables
            .get(&table)
            .map(|t| t.rows().contains_key(id))
    }

    /// A held row, as the server sent it.
    pub fn collection_row(&self, table: SyncTable, id: &str) -> Option<Value> {
        let inner = self.inner.borrow();
        inner
            .tables
            .get(&table)?
            .rows()
            .get(id)
            .map(|r| r.0.clone())
    }

    /// Mark a table as cut at its ceiling (tests: a read past the cap without 1000s of rows).
    pub fn set_truncated(&self, table: SyncTable, truncated: Option<Truncation>) {
        if let Some(t) = self.inner.borrow_mut().tables.get_mut(&table) {
            t.truncated = truncated;
        }
        self.changed();
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────────

    /// Keep the store running while you need it; release the hold when done. The first hold
    /// asks for a read, which the next `run` makes.
    pub fn acquire(&self) -> Hold {
        self.holds.acquire()
    }

    /// When the device copy is next due to be written (the caller's timer calls `run` then).
    pub fn persist_due_at(&self) -> Option<i64> {
        self.inner.borrow().persist.due_at()
    }

    /// Do what was asked: the first hold's read, the grant feed's queue, an access check, sending
    /// what waits, a due write of the copy. Returns when nothing more is asked.
    pub async fn run(&self) {
        self.hydrate().await;
        loop {
            if self.is_disposed() {
                break;
            }
            if self.open_wanted.replace(false) {
                self.sync(sync::Kind::Open).await;
                continue;
            }
            if self.live_sync_wanted.replace(false) {
                self.sync(sync::Kind::Quiet).await;
                continue;
            }
            let (queued, due) = {
                let i = self.inner.borrow();
                (
                    i.access_full || !i.access_tasks.is_empty(),
                    i.access_check_due,
                )
            };
            if queued {
                self.apply_access_queue().await;
                continue;
            }
            if due {
                self.inner.borrow_mut().access_check_due = false;
                self.check_access().await;
                continue;
            }
            break;
        }
        let send = !self.writes.outbox.borrow().is_empty() && !self.inner.borrow().offline;
        if send {
            // What was queued is on the device before the flush can wait on a live write.
            self.when_persisted().await;
            self.flush().await;
        }
        let stopped = self.stop_wanted.replace(false) && !self.holds.held();
        let due = {
            let now = self.now();
            self.inner.borrow_mut().persist.take_due(now)
        };
        if stopped || due {
            self.persist_now();
        }
        self.when_persisted().await;
    }

    // ── Publishing ────────────────────────────────────────────────────────────

    /// Something changed: build the snapshot and send it.
    pub(crate) fn changed(&self) {
        let snap = {
            let mut guard = self.inner.borrow_mut();
            let i = &mut *guard;
            let mut view =
                |t: SyncTable| i.tables.get_mut(&t).map(|c| c.view()).unwrap_or_default();
            let views = snapshot::Views {
                tasks: view(SyncTable::Tasks),
                buckets: view(SyncTable::Buckets),
                tags: view(SyncTable::Tags),
                tag_links: view(SyncTable::TagLinks),
                relations: view(SyncTable::Relations),
                statuses: view(SyncTable::Statuses),
                areas: view(SyncTable::Areas),
                sections: view(SyncTable::Sections),
                teams: view(SyncTable::Teams),
                team_members: view(SyncTable::TeamMembers),
                queue: view(SyncTable::Queue),
                completions: view(SyncTable::Completions),
                comments: view(SyncTable::Comments),
                sessions: view(SyncTable::Sessions),
                reminders: view(SyncTable::Reminders),
                waiting: view(SyncTable::Waiting),
                views: view(SyncTable::Views),
                agent_sessions: view(SyncTable::AgentSessions),
                attachments: view(SyncTable::Attachments),
            };
            let truncated = SYNC_TABLES
                .iter()
                .filter_map(|t| i.tables.get(&t.table).and_then(|c| c.truncated.clone()))
                .collect();
            let base = Snapshot {
                workspace_id: self.workspace_id.clone(),
                user_id: self.user_id.clone(),
                loaded: i.loaded,
                error: i.error.clone(),
                sync_error: i.sync_error.clone(),
                from_cache: i.from_cache,
                rest_loaded: i.rest_loaded,
                offline: i.offline,
                pending: self.writes.outbox.borrow().len(),
                truncated,
                ..Snapshot::default()
            };
            i.lists.build(views, &self.tz, base)
        };
        self.tx.send_replace(Arc::new(snap));
    }

    /// The copy is due to be written.
    pub(crate) fn mark_dirty(&self) {
        let now = self.now();
        self.inner.borrow_mut().persist.changed(now);
    }

    // ── What comes in from outside the reads ──────────────────────────────────

    /// What Realtime heard (`store.ts` `onLive`): another workspace's row is ignored, a delete
    /// forgets, an upsert lands by the live rule, and a project change or a rejoin asks `run` for
    /// a read (an area shows while one of its projects does: it has no event of its own).
    pub fn on_live(&self, event: TasksLiveEvent) {
        if self.is_disposed() {
            return;
        }
        match event {
            TasksLiveEvent::Resync(_) => self.live_sync_wanted.set(true),
            TasksLiveEvent::Access(change) => self.access_changed(change),
            TasksLiveEvent::Change(table, change) => {
                if let LiveChange::Upsert(row) = &change {
                    let ws = row.get("workspace_id").and_then(Value::as_str);
                    if ws.is_some_and(|ws| ws != self.workspace_id) {
                        return;
                    }
                }
                let table = table.sync_table();
                if let (SyncTable::Queue, LiveChange::Upsert(row)) = (table, &change) {
                    self.replace_queue_row(row);
                }
                self.apply_live(table, change);
                if table == SyncTable::Buckets {
                    self.live_sync_wanted.set(true);
                }
            }
        }
    }

    /// A person has a task in their queue once (`mergeQueue`): a later-stamped row for the same
    /// person and task replaces the held one, whose delete may come later or not at all.
    fn replace_queue_row(&self, row: &Value) {
        let field = |r: &Value, k: &str| r.get(k).and_then(Value::as_str).map(str::to_string);
        let (id, user, task) = (
            field(row, "id"),
            field(row, "user_id"),
            field(row, "task_id"),
        );
        let stamp = field(row, "updated_at");
        let mut i = self.inner.borrow_mut();
        let Some(t) = i.tables.get_mut(&SyncTable::Queue) else {
            return;
        };
        let older: Vec<String> = t
            .rows()
            .values()
            .filter(|held| {
                Some(held.id().to_string()) != id
                    && field(&held.0, "user_id") == user
                    && field(&held.0, "task_id") == task
                    && is_newer(stamp.as_deref(), held.updated_at())
            })
            .map(|held| held.id().to_string())
            .collect();
        if !older.is_empty() {
            t.forget(&older, None);
        }
    }

    /// A Realtime change (NT-7): lands only when the server stamped it later.
    pub fn apply_live(&self, table: SyncTable, change: LiveChange) {
        {
            let mut i = self.inner.borrow_mut();
            let Some(t) = i.tables.get_mut(&table) else {
                return;
            };
            match change {
                LiveChange::Upsert(row) => t.apply_rows(&[Row(row)], LandingRule::Live, None),
                LiveChange::Delete(id) => t.forget(&[id], None),
            }
        }
        self.changed();
        self.mark_dirty();
    }

    /// Server rows an op answered with (NT-8 sends the op): they land unless the held copy is
    /// strictly newer.
    pub fn answer(&self, table: SyncTable, rows: Vec<Value>) {
        {
            let mut i = self.inner.borrow_mut();
            let Some(t) = i.tables.get_mut(&table) else {
                return;
            };
            let rows: Vec<Row> = rows.into_iter().map(Row).collect();
            t.apply_rows(&rows, LandingRule::Answer, None);
        }
        self.changed();
        self.mark_dirty();
    }

    // ── The device copy ───────────────────────────────────────────────────────

    /// Read the device copy into the tables, once. A copy from another version is read again
    /// from the server (its outbox stays in the file for NT-8).
    /// Every caller waits for the one read: a read racing it never lands before the copy.
    pub async fn hydrate(&self) {
        self.writes.hydrate_started.set(true);
        self.hydrated.get_or_init(|| self.hydrate_once()).await;
    }

    async fn hydrate_once(&self) {
        let copy = match &self.copies {
            Some(copies) => match copies.read(&self.user_id, &self.workspace_id).await {
                Ok(copy) => {
                    self.writes.copy_read.set(true);
                    copy
                }
                // Unreadable now: what it keeps waiting is merged in at every write until read.
                Err(_) => None,
            },
            None => {
                self.writes.copy_read.set(true);
                None
            }
        };
        if self.is_disposed() {
            // Late writes handed over meanwhile go to the copy (or the next store).
            let late = std::mem::take(&mut *self.writes.late.borrow_mut());
            for entry in late {
                self.hand_off(entry).await;
            }
            return;
        }
        let Some(copy) = copy else {
            self.adopt_outbox(&[]);
            return;
        };
        // Any version: what waited to sync still goes, first.
        if copy.meta.version != COPY_VERSION {
            self.adopt_outbox(&copy.outbox);
            return;
        }
        {
            let mut i = self.inner.borrow_mut();
            let mut has_rows = false;
            for t in &SYNC_TABLES {
                let Some(stored) = copy.tables.get(t.table.source().table) else {
                    continue;
                };
                let rows: Vec<Row> = stored
                    .rows
                    .iter()
                    .filter_map(|r| serde_json::from_str(&r.json).ok().map(Row))
                    .collect();
                has_rows |= !rows.is_empty();
                if let Some(table) = i.tables.get_mut(&t.table) {
                    // A live change that landed first is newer than the copy: it stays.
                    table.restore(CollectionCopy {
                        rows,
                        cursor: stored.cursor.clone(),
                    });
                }
            }
            i.rest_loaded = copy.meta.rest_loaded;
            i.full_read_at = copy.meta.full_read_at.unwrap_or(0);
            if has_rows {
                i.from_cache = true;
                i.loaded = true;
            }
        }
        self.adopt_outbox(&copy.outbox);
        self.changed();
    }

    /// Take what to write now (a dispose right after must not empty it); `when_persisted`
    /// writes it. Only the rows each table touched since the last write.
    pub fn persist_now(&self) {
        let mut i = self.inner.borrow_mut();
        if i.disposed || self.copies.is_none() {
            return;
        }
        // The outbox goes only when it changed here (a copy's entries this build can't read stay).
        let outbox = self.writes.dirty.replace(false).then(|| self.writes.rows());
        // Nothing read yet: don't overwrite a copy with an empty one; what waits still goes.
        if !i.loaded {
            if outbox.is_some() {
                i.writes.push(CopyWrite {
                    outbox,
                    ..CopyWrite::default()
                });
            }
            return;
        }
        let mut tables = Vec::new();
        for t in &SYNC_TABLES {
            let Some(table) = i.tables.get_mut(&t.table) else {
                continue;
            };
            let mut write = TableWrite {
                cursor: Some(table.cursor.clone()),
                ..TableWrite::default()
            };
            let copy_row = |r: &Row| CopyRow {
                id: r.id().to_string(),
                stamp: r.updated_at().map(str::to_string),
                json: r.0.to_string(),
            };
            match table.take_touched() {
                Some(Touched::All) => {
                    write.replace = true;
                    write.upserts = table.rows().values().map(copy_row).collect();
                }
                Some(Touched::Ids(ids)) => {
                    for id in ids {
                        match table.rows().get(&id) {
                            Some(row) => write.upserts.push(copy_row(row)),
                            None => write.deletes.push(id),
                        }
                    }
                }
                None => {}
            }
            tables.push((t.table.source().table.to_string(), write));
        }
        let meta = CopyMeta {
            version: COPY_VERSION,
            rest_loaded: i.rest_loaded,
            full_read_at: Some(i.full_read_at),
        };
        i.writes.push(CopyWrite {
            tables,
            meta: Some(meta),
            outbox,
        });
        // Written now: the throttle starts over.
        if let Some(due) = i.persist.due_at() {
            i.persist.take_due(due);
        }
    }

    /// Resolves once every write of the device copy asked for so far has landed. A write that
    /// fails (a full disk) is dropped: the next one carries the rows it touched again only if
    /// they change again, so a failed write asks for a whole one.
    pub async fn when_persisted(&self) {
        let Some(copies) = self.copies.clone() else {
            return;
        };
        loop {
            let next = {
                let mut i = self.inner.borrow_mut();
                if i.wiped {
                    i.writes.clear();
                }
                if i.writes.is_empty() {
                    None
                } else {
                    Some(i.writes.remove(0))
                }
            };
            let Some(mut write) = next else {
                return;
            };
            if let Some(ours) = write.outbox.take() {
                write.outbox = Some(self.merged_outbox(ours).await);
            }
            if copies
                .write(&self.user_id, &self.workspace_id, write)
                .await
                .is_err()
            {
                let mut i = self.inner.borrow_mut();
                for t in i.tables.values_mut() {
                    t.replace_slice(|_| false, &[]);
                }
                drop(i);
                // Due again: the next `run` writes it whole.
                self.mark_dirty();
            }
        }
    }
}

impl<S: TasksServer> RegisteredStore for Store<S> {
    fn user_id(&self) -> &str {
        &self.user_id
    }

    fn workspace_id(&self) -> &str {
        &self.workspace_id
    }

    /// Stop for good (sign-out, another person): nothing is written after this. `persist: false`
    /// drops what wasn't written yet (the copy is being wiped).
    fn dispose(&self, opts: DisposeOpts) {
        {
            let mut i = self.inner.borrow_mut();
            if !opts.persist {
                i.wiped = true;
                i.writes.clear();
            }
            if opts.erase {
                i.erased = true;
            }
        }
        if opts.persist {
            self.persist_now();
        }
        {
            let mut i = self.inner.borrow_mut();
            i.disposed = true;
            i.tables.clear();
            i.access_full = false;
            i.access_tasks.clear();
        }
        self.writes.outbox.borrow_mut().clear();
        status_order::wake();
        // A view still holding it (closing after sign-out) reads nothing.
        self.changed();
    }
}
