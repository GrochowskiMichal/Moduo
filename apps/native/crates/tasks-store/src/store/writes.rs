//! The store's writes (NT-8, `store.ts` :1516-1960): optimistic overlays settled by the server's
//! answer, and the outbox of captures and check-offs kept with the device copy and sent in order.
//!
//! The traps this file exists for:
//!   - **A resend never makes a second row.** A create goes through the idempotent
//!     `tasks_op_create` under the task's own id; every entry has its own id too.
//!   - **An echo lands under the overlay.** A Realtime echo of my own write is a server row like any
//!     other; the overlay goes only when the answer arrives (or the write fails).
//!   - **A refusal is not a retry.** A refused entry leaves the outbox, its change rolls back, and
//!     the store hands out a `Refusal` with the server's words (the app's toast).
//!   - **In order.** A status write never leaves while an older one for its task is on its way:
//!     queued behind it, or held by the flush (`status_order`). A live one that failed on the
//!     network goes back in front of what was queued for its task since.
//!   - **A late write goes to the person's next store** (`docs/decisions/data.md`, 2026-10-24): one
//!     whose answer comes after its store stopped joins that person's next store, else their
//!     device copy, never an outbox nobody keeps. After account deletion it is dropped.
//!   - **Nothing runs on its own.** `enqueue` sends nothing; the next `run` flushes.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::rc::{Rc, Weak};

use moduo_sync_kernel::outbox::{drain_outbox, Backoff, Before, Drain, Outbox, OutboxPolicy};
use moduo_sync_kernel::overlay::{next_op, RowOverlay};
use moduo_sync_kernel::registry::owner_key;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::server::StatusOp;
use super::status_order::{self, StatusTurns};
use super::{Row, ServerError, Store, StoreOptions, TasksServer};
use crate::device_copy::{CopyWrite, DeviceCopies, OutboxRow};
use crate::reads::SyncTable;

/// What waits for the network (offline captures and check-offs).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum OutboxEntry {
    Create {
        id: String,
        /// The task's server row (snake_case), under its own id.
        task: Value,
        /// Also line it up at the end of my queue once it exists.
        #[serde(default)]
        queue: bool,
    },
    Status {
        id: String,
        task_id: String,
        /// A status id, or a category word.
        status: String,
        #[serde(default)]
        recurrence: Option<Value>,
        /// Where it goes in its new column (a Board drop or a selection's move).
        #[serde(default)]
        position: Option<String>,
        /// What the row shows meanwhile (snake_case columns).
        fields: Map<String, Value>,
    },
}

fn object(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

fn field<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

impl OutboxEntry {
    pub fn create(id: &str, task: Value) -> Self {
        Self::Create {
            id: id.into(),
            task,
            queue: false,
        }
    }

    pub fn status(id: &str, task_id: &str, status: &str, fields: Value) -> Self {
        Self::Status {
            id: id.into(),
            task_id: task_id.into(),
            status: status.into(),
            recurrence: None,
            position: None,
            fields: object(fields),
        }
    }

    pub fn id(&self) -> &str {
        match self {
            Self::Create { id, .. } | Self::Status { id, .. } => id,
        }
    }

    /// The task it writes.
    pub fn task_id(&self) -> &str {
        match self {
            Self::Create { task, .. } => field(task, "id"),
            Self::Status { task_id, .. } => task_id,
        }
    }

    /// As the device copy keeps it.
    pub fn to_row(&self) -> OutboxRow {
        OutboxRow {
            id: self.id().to_string(),
            json: serde_json::to_string(self).unwrap_or_default(),
        }
    }

    /// One the device copy kept (`None`: not one this build reads).
    pub fn from_row(row: &OutboxRow) -> Option<Self> {
        serde_json::from_str::<Self>(&row.json)
            .ok()
            .filter(|e| e.id() == row.id)
    }
}

impl moduo_sync_kernel::outbox::OutboxEntry for OutboxEntry {
    fn id(&self) -> &str {
        OutboxEntry::id(self)
    }
}

/// A fresh entry id.
pub fn new_entry_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// A change shown before the server has it.
#[derive(Clone, Debug, PartialEq)]
pub enum Overlay {
    Patch {
        table: SyncTable,
        id: String,
        fields: Map<String, Value>,
    },
    Insert {
        table: SyncTable,
        row: Value,
    },
    Remove {
        table: SyncTable,
        id: String,
    },
}

impl Overlay {
    pub fn patch(table: SyncTable, id: &str, fields: Value) -> Self {
        Self::Patch {
            table,
            id: id.into(),
            fields: object(fields),
        }
    }

    pub fn insert(table: SyncTable, row: Value) -> Self {
        Self::Insert { table, row }
    }

    pub fn remove(table: SyncTable, id: &str) -> Self {
        Self::Remove {
            table,
            id: id.into(),
        }
    }
}

/// Server rows an op answered with, by table.
pub type Answers = Vec<(SyncTable, Vec<Value>)>;

/// How a write went.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sent {
    /// The server has it.
    Saved,
    /// It waits on the device, sent in order once the connection is back.
    Queued,
}

/// A status change from any surface.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusInput {
    pub task_id: String,
    pub status: String,
    /// What the row shows meanwhile (snake_case columns).
    pub fields: Map<String, Value>,
    pub recurrence: Option<Value>,
}

impl StatusInput {
    pub fn new(task_id: &str, status: &str, fields: Value) -> Self {
        Self {
            task_id: task_id.into(),
            status: status.into(),
            fields: object(fields),
            recurrence: None,
        }
    }
}

/// What a create did.
#[derive(Clone, Debug, PartialEq)]
pub struct Created {
    /// The server's row (`None`: queued).
    pub saved: Option<Value>,
    pub queued: bool,
}

/// A queued write the server refused: the app says so (a toast), in the server's words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Refusal {
    pub title: String,
    pub why: String,
}

/// The write side's state, apart from `Inner` so a flush can hold the outbox's cell.
pub(crate) struct Writes {
    pub outbox: RefCell<Outbox<OutboxEntry>>,
    /// The overlay op of each outbox entry on show.
    ops: RefCell<HashMap<String, u64>>,
    refusals: RefCell<Vec<Refusal>>,
    /// Late writes handed over while the copy was still being read.
    late: RefCell<Vec<OutboxEntry>>,
    /// The outbox changed since the copy last got it.
    pub dirty: Cell<bool>,
    flushing: Cell<bool>,
    pub hydrate_started: Cell<bool>,
    turns: StatusTurns,
    backoff: RefCell<Backoff>,
}

impl Writes {
    pub fn new(retry_ms: i64) -> Self {
        Self {
            outbox: RefCell::new(Outbox::new(OutboxPolicy::FifoDropOnRefusal)),
            ops: RefCell::default(),
            refusals: RefCell::default(),
            late: RefCell::default(),
            dirty: Cell::new(false),
            flushing: Cell::new(false),
            hydrate_started: Cell::new(false),
            turns: StatusTurns::default(),
            backoff: RefCell::new(Backoff::new(3_000, retry_ms.max(3_000) as u64)),
        }
    }

    pub fn rows(&self) -> Vec<OutboxRow> {
        self.outbox
            .borrow()
            .list()
            .iter()
            .map(OutboxEntry::to_row)
            .collect()
    }
}

/// What reaches a person's running store once its own stopped.
trait LateSink {
    fn take_late(&self, entry: OutboxEntry) -> bool;
    fn addr(&self) -> usize;
}

thread_local! {
    /// The newest shared store per person and workspace.
    static LATE: RefCell<HashMap<String, Weak<dyn LateSink>>> = RefCell::new(HashMap::new());
}

/// A write on its way: settle it with the server's rows, or fail it. Once.
pub struct PendingWrite<'a, S: TasksServer> {
    store: &'a Store<S>,
    op: u64,
    open: Cell<bool>,
}

impl<S: TasksServer> PendingWrite<'_, S> {
    pub fn op(&self) -> u64 {
        self.op
    }

    /// Show more changes under the same op.
    pub fn add(&self, changes: Vec<Overlay>) {
        if self.open.get() {
            self.store.show(self.op, changes);
        }
    }

    /// The server took it: its rows land (unless one held is newer) and the op's changes go.
    pub fn settle(self, answers: Answers) {
        if !self.open.replace(false) {
            return;
        }
        self.store.land_answers(answers);
        self.store.drop_op(self.op);
        self.store.changed();
        self.store.mark_dirty();
    }

    /// The server refused (or nothing was sent): only this op's changes go.
    pub fn fail(self) {
        if !self.open.replace(false) {
            return;
        }
        self.store.drop_op(self.op);
        self.store.changed();
    }
}

impl<S: TasksServer + 'static> Store<S> {
    /// A store a late write can reach: the newest for its person and workspace takes what the
    /// store before it still had on its way (MOD-569). The app and the registry make stores so.
    pub fn shared(server: S, user_id: &str, workspace_id: &str, opts: StoreOptions) -> Rc<Self> {
        let store = Rc::new(Self::new(server, user_id, workspace_id, opts));
        let sink: Weak<dyn LateSink> = Rc::downgrade(&store) as Weak<dyn LateSink>;
        LATE.with(|late| {
            late.borrow_mut()
                .insert(owner_key(user_id, workspace_id), sink)
        });
        store
    }
}

impl<S: TasksServer> LateSink for Store<S> {
    fn take_late(&self, entry: OutboxEntry) -> bool {
        if self.is_disposed() || !self.writes.hydrate_started.get() {
            return false;
        }
        if self.hydrated.initialized() {
            self.enqueue_with(entry, true);
        } else {
            // Joins once the copy is read, in front of what is queued for its task.
            self.writes.late.borrow_mut().push(entry);
        }
        true
    }

    fn addr(&self) -> usize {
        self as *const Self as usize
    }
}

impl<S: TasksServer> Store<S> {
    // ── Overlays ──────────────────────────────────────────────────────────────

    fn show(&self, op: u64, changes: Vec<Overlay>) {
        {
            let mut i = self.inner.borrow_mut();
            for change in changes {
                let (table, overlay) = match change {
                    Overlay::Patch { table, id, fields } => {
                        (table, RowOverlay::Patch { id, fields })
                    }
                    Overlay::Insert { table, row } => (table, RowOverlay::Insert(Row(row))),
                    Overlay::Remove { table, id } => (table, RowOverlay::Remove(id)),
                };
                if let Some(t) = i.tables.get_mut(&table) {
                    t.show(op, overlay);
                }
            }
        }
        self.changed();
    }

    fn drop_op(&self, op: u64) {
        for t in self.inner.borrow_mut().tables.values_mut() {
            t.drop_op(op);
        }
    }

    fn land_answers(&self, answers: Answers) {
        let mut i = self.inner.borrow_mut();
        for (table, rows) in answers {
            if rows.is_empty() {
                continue;
            }
            if let Some(t) = i.tables.get_mut(&table) {
                let rows: Vec<Row> = rows.into_iter().map(Row).collect();
                t.apply_rows(&rows, moduo_sync_kernel::landing::LandingRule::Answer, None);
            }
        }
    }

    /// Show `changes` at once; settle or fail the returned write when the server answers.
    pub fn begin(&self, changes: Vec<Overlay>) -> PendingWrite<'_, S> {
        let write = PendingWrite {
            store: self,
            op: next_op(),
            open: Cell::new(true),
        };
        if !changes.is_empty() {
            self.show(write.op, changes);
        }
        write
    }

    // ── What waits ────────────────────────────────────────────────────────────

    /// What waits to sync, in order, as the device copy keeps it (a sign-out keeps it).
    pub fn waiting_entries(&self) -> Vec<OutboxRow> {
        self.writes.rows()
    }

    /// What waits to sync, in order.
    pub fn outbox(&self) -> Vec<OutboxEntry> {
        self.writes.outbox.borrow().list().to_vec()
    }

    /// Outbox ids this store sent or dropped (a sign-out must not keep them).
    pub fn handled_ids(&self) -> Vec<String> {
        self.writes.outbox.borrow().handled_ids()
    }

    /// Whether anything for this task still waits in the outbox, including the entry a flush is
    /// sending right now: a later write for it must queue behind those.
    pub fn has_outbox_entries(&self, task_id: &str) -> bool {
        self.waits_for(task_id, None)
    }

    fn waits_for(&self, task_id: &str, turn: Option<&status_order::Turn>) -> bool {
        self.writes
            .outbox
            .borrow()
            .some(|e| e.task_id() == task_id && !turn.is_some_and(|t| t.blocks(e.id())))
    }

    /// Whether a status write for this task must wait in the outbox: something for it waits there,
    /// or an older one is on its way live (this store's, or the one before it for this person).
    pub fn status_must_wait(&self, task_id: &str) -> bool {
        self.must_wait(task_id, None)
    }

    fn must_wait(&self, task_id: &str, turn: Option<&status_order::Turn>) -> bool {
        self.waits_for(task_id, turn) || status_order::is_live(&self.live_key(task_id))
    }

    fn live_key(&self, task_id: &str) -> String {
        format!("{}:{task_id}", owner_key(&self.user_id, &self.workspace_id))
    }

    /// The refused writes since the last call, for the app to say so.
    pub fn take_refusals(&self) -> Vec<Refusal> {
        std::mem::take(&mut *self.writes.refusals.borrow_mut())
    }

    // ── Offline ───────────────────────────────────────────────────────────────

    /// The network looks gone: hold writes until it's back.
    pub fn went_offline(&self) {
        let changed = {
            let mut i = self.inner.borrow_mut();
            !std::mem::replace(&mut i.offline, true)
        };
        status_order::wake();
        if changed {
            self.changed();
        }
    }

    /// While offline, how long the caller's timer waits before `sync_now`: 3 s, doubling, at most
    /// the retry time (20 s). `None` once online (and the waits start over).
    pub fn retry_in_ms(&self) -> Option<u64> {
        let mut backoff = self.writes.backoff.borrow_mut();
        if self.inner.borrow().offline {
            Some(backoff.next())
        } else {
            backoff.reset();
            None
        }
    }

    // ── Sending ───────────────────────────────────────────────────────────────

    /// A status change from any surface: shown at once, sent through the status op, the server's
    /// row kept; offline, behind an older write for its task, or when the connection goes on the
    /// way, it waits on the device. A refusal is the error (only its fields go back).
    pub async fn send_status(&self, input: StatusInput) -> Result<Sent, ServerError> {
        let entry = || OutboxEntry::Status {
            id: new_entry_id(),
            task_id: input.task_id.clone(),
            status: input.status.clone(),
            recurrence: input.recurrence.clone(),
            position: None,
            fields: input.fields.clone(),
        };
        if self.is_disposed() {
            self.hand_off(entry()).await;
            return Ok(Sent::Queued);
        }
        if self.inner.borrow().offline || self.status_must_wait(&input.task_id) {
            self.enqueue(entry());
            return Ok(Sent::Queued);
        }
        // On its way until its fallback is done too.
        let _live = status_order::track(self.live_key(&input.task_id));
        let write = self.begin(vec![Overlay::Patch {
            table: SyncTable::Tasks,
            id: input.task_id.clone(),
            fields: input.fields.clone(),
        }]);
        let op = StatusOp {
            task_id: input.task_id.clone(),
            status: input.status.clone(),
            recurrence: input.recurrence.clone(),
            position: None,
        };
        match self.server.set_status(&self.workspace_id, &op).await {
            Ok(saved) => {
                write.settle(vec![(SyncTable::Tasks, vec![saved])]);
                Ok(Sent::Saved)
            }
            Err(ServerError::Network) => {
                write.fail();
                self.went_offline();
                self.requeue_live(entry()).await;
                Ok(Sent::Queued)
            }
            Err(e) => {
                write.fail();
                Err(e)
            }
        }
    }

    /// Send a status op for this task live once nothing older for it is on its way: a drop's
    /// status part, whose Undo needs the server's row (MOD-561). What is queued for the task while
    /// it waits goes after it. Offline or stopped first, it fails as a lost connection. What it
    /// waits behind goes out with the next `run`.
    pub async fn send_status_in_turn<T, F>(
        &self,
        task_id: &str,
        op: impl FnOnce() -> F,
    ) -> Result<T, ServerError>
    where
        F: Future<Output = Result<T, ServerError>>,
    {
        let turn = self.writes.turns.take(task_id);
        struct End<'a>(&'a StatusTurns, &'a str, Rc<status_order::Turn>);
        impl Drop for End<'_> {
            fn drop(&mut self) {
                self.0.end(self.1, &self.2);
            }
        }
        let _end = End(&self.writes.turns, task_id, turn.clone());
        loop {
            if self.is_disposed() || self.inner.borrow().offline {
                return Err(ServerError::Network);
            }
            let waiting = status_order::next_wake_if(|| {
                !self.is_disposed()
                    && !self.inner.borrow().offline
                    && self.must_wait(task_id, Some(&turn))
            });
            if !waiting.await {
                if self.is_disposed() || self.inner.borrow().offline {
                    return Err(ServerError::Network);
                }
                let _live = status_order::track(self.live_key(task_id));
                return op().await;
            }
        }
    }

    /// Create a task (a server row, under its own id; a `tmp-` id shows as "still saving" and is
    /// sent without the prefix). Offline, or when the connection goes on the way, it waits in the
    /// outbox (`queued`). A refusal is the error (nothing stays shown). `queue`: also line it up
    /// at the end of my queue once it exists (only the outbox does it; online, the caller does).
    pub async fn send_create(&self, task: Value, queue: bool) -> Result<Created, ServerError> {
        let shown_id = field(&task, "id").to_string();
        let client_id = match shown_id.strip_prefix("tmp-").unwrap_or(&shown_id) {
            "" => new_entry_id(),
            id => id.to_string(),
        };
        let mut sent = task.clone();
        if let Some(row) = sent.as_object_mut() {
            row.insert("id".into(), Value::String(client_id));
        }
        let queue_it = |sent: Value| {
            self.enqueue(OutboxEntry::Create {
                id: new_entry_id(),
                task: sent,
                queue,
            });
            Created {
                saved: None,
                queued: true,
            }
        };
        if self.inner.borrow().offline || self.is_disposed() {
            return Ok(queue_it(sent));
        }
        let write = self.begin(vec![Overlay::insert(SyncTable::Tasks, task)]);
        match self.server.create_task(&self.workspace_id, &sent).await {
            Ok(saved) => {
                write.settle(vec![(SyncTable::Tasks, vec![saved.clone()])]);
                Ok(Created {
                    saved: Some(saved),
                    queued: false,
                })
            }
            Err(ServerError::Network) => {
                write.fail();
                self.went_offline();
                Ok(queue_it(sent))
            }
            Err(e) => {
                write.fail();
                Err(e)
            }
        }
    }

    /// A capture or a check-off for later: shown at once, kept with the device copy, sent in order
    /// by the next `run`. False: this store has stopped (the caller's next store takes it).
    pub fn enqueue(&self, entry: OutboxEntry) -> bool {
        if self.is_disposed() {
            return false;
        }
        self.enqueue_with(entry, false);
        true
    }

    /// `was_live`: it was sent live and the connection went, so it goes in front of anything
    /// queued for its task since (newer, and still on show).
    fn enqueue_with(&self, entry: OutboxEntry, was_live: bool) {
        let task = entry.task_id().to_string();
        if !was_live {
            self.writes.turns.queue_behind(&task, entry.id());
        }
        let in_front = {
            let mut outbox = self.writes.outbox.borrow_mut();
            if was_live {
                outbox.push_before(entry.clone(), |e| e.task_id() == task)
            } else {
                outbox.push(entry.clone());
                false
            }
        };
        if !in_front {
            self.show_entry(&entry);
        }
        self.writes.dirty.set(true);
        self.changed();
        self.persist_now();
        status_order::wake();
    }

    /// A live write that came back: in front here, or to the person's next store or copy.
    async fn requeue_live(&self, entry: OutboxEntry) {
        if self.is_disposed() {
            self.hand_off(entry).await;
        } else {
            self.enqueue_with(entry, true);
        }
    }

    /// A write back after this store stopped: to the person's next store, else their copy
    /// (MOD-569); dropped after account deletion.
    async fn hand_off(&self, entry: OutboxEntry) {
        if self.inner.borrow().erased {
            return;
        }
        let key = owner_key(&self.user_id, &self.workspace_id);
        let next = LATE.with(|late| late.borrow().get(&key).and_then(Weak::upgrade));
        if let Some(next) = next {
            if next.addr() != self as *const Self as usize && next.take_late(entry.clone()) {
                return;
            }
        }
        let Some(copies) = self.copies.clone() else {
            return;
        };
        keep_late(&copies, &self.user_id, &self.workspace_id, &entry).await;
    }

    fn show_entry(&self, entry: &OutboxEntry) {
        let change = match entry {
            OutboxEntry::Create { task, .. } => Overlay::insert(SyncTable::Tasks, task.clone()),
            OutboxEntry::Status {
                task_id, fields, ..
            } => Overlay::Patch {
                table: SyncTable::Tasks,
                id: task_id.clone(),
                fields: fields.clone(),
            },
        };
        let op = next_op();
        self.show(op, vec![change]);
        self.writes
            .ops
            .borrow_mut()
            .insert(entry.id().to_string(), op);
    }

    /// Take on what the device copy kept (sent again safely: same ids), in front of what this
    /// store queued before the copy was read; then the late writes handed over meanwhile.
    pub(super) fn adopt_outbox(&self, rows: &[OutboxRow]) {
        let joined: Vec<OutboxEntry> = {
            let mut outbox = self.writes.outbox.borrow_mut();
            let mine: HashSet<String> = outbox.list().iter().map(|e| e.id().to_string()).collect();
            let joined: Vec<OutboxEntry> = rows
                .iter()
                .filter_map(OutboxEntry::from_row)
                .filter(|e| !mine.contains(e.id()) && !outbox.is_handled(e.id()))
                .collect();
            for e in &joined {
                outbox.push_before(e.clone(), |x| mine.contains(x.id()));
            }
            joined
        };
        for e in &joined {
            self.show_entry(e);
        }
        let late = std::mem::take(&mut *self.writes.late.borrow_mut());
        for e in late {
            self.enqueue_with(e, true);
        }
        if !joined.is_empty() {
            self.changed();
        }
    }

    /// Before the copy is read, what it keeps waiting goes in front of what this store writes.
    pub(super) async fn merged_outbox(&self, ours: Vec<OutboxRow>) -> Vec<OutboxRow> {
        if self.hydrated.initialized() {
            return ours;
        }
        let Some(copies) = self.copies.clone() else {
            return ours;
        };
        let stored = match copies.read(&self.user_id, &self.workspace_id).await {
            Ok(Some(copy)) => copy.outbox,
            _ => return ours,
        };
        let outbox = self.writes.outbox.borrow();
        let mine: HashSet<&str> = ours.iter().map(|r| r.id.as_str()).collect();
        let mut rows: Vec<OutboxRow> = stored
            .into_iter()
            .filter(|r| !mine.contains(r.id.as_str()) && !outbox.is_handled(&r.id))
            .collect();
        rows.extend(ours);
        rows
    }

    /// Send what waits, in order, one at a time.
    pub async fn flush(&self) {
        if self.writes.flushing.get() || self.inner.borrow().offline || self.is_disposed() {
            return;
        }
        self.writes.flushing.set(true);
        drain_outbox(&self.writes.outbox, &mut Flush { store: self }).await;
        self.writes.flushing.set(false);
        status_order::wake();
    }

    async fn send_entry(&self, entry: &OutboxEntry) -> Result<Answers, ServerError> {
        let ws = &self.workspace_id;
        match entry {
            OutboxEntry::Create { task, queue, .. } => {
                let saved = self.server.create_task(ws, task).await?;
                let mut answers = vec![(SyncTable::Tasks, vec![saved.clone()])];
                if *queue {
                    // A lost connection keeps the entry (sent again: the same task, the add a
                    // no-op); a refused add leaves the task unqueued.
                    match self.server.queue_add(ws, field(&saved, "id")).await {
                        Ok(rows) => answers.push((SyncTable::Queue, rows)),
                        Err(ServerError::Network) => return Err(ServerError::Network),
                        Err(ServerError::Refused(_)) => {}
                    }
                }
                Ok(answers)
            }
            OutboxEntry::Status {
                task_id,
                status,
                recurrence,
                position,
                ..
            } => {
                let op = StatusOp {
                    task_id: task_id.clone(),
                    status: status.clone(),
                    recurrence: recurrence.clone(),
                    position: position.clone(),
                };
                let saved = self.server.set_status(ws, &op).await?;
                Ok(vec![(SyncTable::Tasks, vec![saved])])
            }
        }
    }

    /// An entry left the outbox: its overlay goes, the copy follows.
    fn entry_done(&self, entry: &OutboxEntry) {
        let op = self.writes.ops.borrow_mut().remove(entry.id());
        if let Some(op) = op {
            self.drop_op(op);
        }
        self.writes.dirty.set(true);
        self.persist_now();
        self.changed();
        status_order::wake();
    }
}

/// The store's side of a drain.
struct Flush<'a, S: TasksServer> {
    store: &'a Store<S>,
}

impl<S: TasksServer> Drain<OutboxEntry> for Flush<'_, S> {
    type Value = Answers;
    type Error = ServerError;

    fn running(&self) -> bool {
        !self.store.inner.borrow().offline && !self.store.is_disposed()
    }

    /// An older status write for its task still on its way live: wait for it (MOD-587). One that
    /// failed came back in front: pick again. Queued while a drop waited its turn: after that one.
    async fn before(&mut self, entry: &OutboxEntry) -> Before {
        let store = self.store;
        if store
            .writes
            .turns
            .held_back(entry.task_id(), entry.id())
            .await
        {
            return Before::Skip;
        }
        let key = store.live_key(entry.task_id());
        if !status_order::is_live(&key) {
            return Before::Send;
        }
        status_order::wait_while(|| status_order::is_live(&key)).await;
        Before::Skip
    }

    async fn send(&mut self, entry: &OutboxEntry) -> Result<Answers, ServerError> {
        self.store.send_entry(entry).await
    }

    fn is_network(&self, error: &ServerError) -> bool {
        *error == ServerError::Network
    }

    fn sent(&mut self, entry: OutboxEntry, answers: Answers, _was_queued: bool) {
        self.store.land_answers(answers);
        self.store.entry_done(&entry);
        self.store.mark_dirty();
    }

    /// Refused: it won't go through later either. It left the outbox; say so and show what the
    /// server holds.
    fn refused(&mut self, entry: OutboxEntry, error: ServerError) {
        self.store.entry_done(&entry);
        let title = match &entry {
            OutboxEntry::Create { task, .. } => {
                let t = field(task, "title");
                format!(
                    "Couldn't sync “{}”",
                    if t.is_empty() { "Untitled" } else { t }
                )
            }
            OutboxEntry::Status { .. } => "Couldn't sync a change".into(),
        };
        self.store.writes.refusals.borrow_mut().push(Refusal {
            title,
            why: error.to_string(),
        });
    }

    fn offline(&mut self, _entry: OutboxEntry, _error: ServerError) {
        self.store.went_offline();
    }
}

/// Keep a late write in the person's device copy, in front of what waits there for its task.
async fn keep_late(copies: &DeviceCopies, user: &str, ws: &str, entry: &OutboxEntry) {
    let Ok(copy) = copies.read(user, ws).await else {
        return;
    };
    let mut rows = copy.map(|c| c.outbox).unwrap_or_default();
    rows.retain(|r| r.id != entry.id());
    let at = rows
        .iter()
        .position(|r| OutboxEntry::from_row(r).is_some_and(|e| e.task_id() == entry.task_id()));
    rows.insert(at.unwrap_or(rows.len()), entry.to_row());
    let _ = copies
        .write(
            user,
            ws,
            CopyWrite {
                outbox: Some(rows),
                ..CopyWrite::default()
            },
        )
        .await;
}
