//! The NT-6 store's test kit, ported from \`apps/app/src/lib/sync/store.fake.spec.ts\`: a fake
//! server that answers the store's reads like PostgREST does and records each one, the rows the
//! TS tests build (in the database's snake_case shape), and a store wired to it.
//!
//! The trap it exists for: the store must be driven the way the app drives it. Nothing here runs
//! on its own: \`settled\` is \`Store::run\`, which does what a hold and the store's timers asked for.

#![allow(dead_code)]

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use futures_channel::oneshot;
use jiff::tz::TimeZone;
use moduo_contracts::vocab::AccessChangeResource;
use moduo_sync_kernel::collection::CollectionRead;
use moduo_sync_kernel::registry::{CopyStore, LifecycleOptions, PersonLifecycle, StoreRegistry};
use moduo_tasks_store::device_copy::{CopyWrite, DeviceCopies, OutboxRow};
use moduo_tasks_store::reads::{
    AccessChange, AccessResult, IdsResult, Part, ReadInput, SearchResult, SyncTable,
};
use moduo_tasks_store::store::{
    OutboxEntry, ServerError, Snapshot, StatusOp, Store, StoreOptions, TasksServer, Timing,
};
use serde_json::{json, Value};
use tempfile::TempDir;

pub const WS: &str = "ws-1";
pub const ME: &str = "u-me";
/// An old stamp: past any delta's lookback.
pub const OLD: &str = "2026-10-01T08:00:00.000000+00:00";

pub fn at(minute: u32) -> String {
    format!("2026-10-11T10:{minute:02}:00.000000+00:00")
}

/// \`over\` laid on \`row\`.
pub fn with(mut row: Value, over: Value) -> Value {
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    row
}

pub fn task(id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "number": null, "owner_id": ME, "assignee_id": ME,
        "creator_unknown": false, "bucket_id": "inbox", "parent_id": null, "title": id,
        "description": "", "due_date": null, "due_on": null, "due_time": null,
        "scheduled_at": null, "duration_minutes": null, "time_spent_seconds": 0,
        "recurrence": null, "energy_level": null, "priority": null, "status": "todo",
        "status_id": null, "status_category": "todo", "completed_at": null,
        "completed_by": null, "committed_for": null, "commit_order": null,
        "reschedule_count": 0, "position": id, "created_at": at(0), "updated_at": at(1),
        "deleted_at": null,
    })
}

pub fn project(id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "owner_id": ME, "name": id, "is_system": false,
        "group_label": null, "position": id, "created_at": at(0), "updated_at": at(1),
        "deleted_at": null,
    })
}

pub fn queue_row(id: &str, task_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "user_id": ME, "task_id": task_id, "position": id,
        "queued_at": updated_at, "updated_at": updated_at,
    })
}

pub fn tag_link(id: &str, entity_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "tag_id": "tag-1", "entity_type": "task",
        "entity_id": entity_id, "created_at": updated_at, "updated_at": updated_at,
    })
}

pub fn relation(id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "blocker_task_id": "a", "blocked_task_id": "b",
        "created_at": updated_at, "updated_at": updated_at,
    })
}

pub fn status_row(id: &str, project_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "project_id": project_id, "category": "todo",
        "name": id, "created_at": updated_at, "updated_at": updated_at, "deleted_at": null,
    })
}

pub fn area(id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "name": id, "created_at": at(0), "updated_at": at(1),
        "deleted_at": null,
    })
}

pub fn comment(id: &str, task_id: &str, updated_at: &str) -> Value {
    json!({ "id": id, "entity_id": task_id, "updated_at": updated_at, "deleted_at": null })
}

pub fn completion(id: &str, task_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "task_id": task_id, "completed_at": updated_at,
        "cycle_key": "once", "updated_at": updated_at, "deleted_at": null,
    })
}

pub fn change(
    id: &str,
    kind: AccessChangeResource,
    resource_id: &str,
    changed_at: &str,
) -> AccessChange {
    AccessChange {
        id: id.into(),
        resource_type: kind,
        resource_id: resource_id.into(),
        changed_at: changed_at.into(),
    }
}

fn s<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn is_deleted(row: &Value) -> bool {
    !s(row, "deleted_at").is_empty()
}

#[derive(Default)]
pub struct FakeInner {
    pub tables: RefCell<HashMap<SyncTable, Vec<Value>>>,
    /// Hard deletes' tombstones (TV-D11b): id and when.
    pub graves: RefCell<HashMap<SyncTable, Vec<(String, String)>>>,
    /// Tables this database can only read whole (before TV-D11b's migration).
    pub whole_only: RefCell<HashSet<SyncTable>>,
    /// The grant feed.
    pub feed: RefCell<Vec<AccessChange>>,
    pub reads: RefCell<Vec<ReadInput>>,
    pub ids_calls: Cell<usize>,
    pub ids_incomplete: Cell<bool>,
    pub access_calls: RefCell<Vec<Option<String>>>,
    pub search_calls: Cell<usize>,
    pub offline: Cell<bool>,
    /// A read refused by the server (not the network), when set.
    pub refuse: RefCell<Option<String>>,
    /// Tasks the create op made (an idempotent resend makes none), and every status op that
    /// landed, as (task, status).
    pub created: RefCell<Vec<String>>,
    pub status_calls: RefCell<Vec<(String, String)>>,
    /// The next status op waits for this: `true` lets it through, `false` loses the connection.
    status_gate: RefCell<Option<oneshot::Receiver<bool>>>,
    rest_gate: RefCell<Option<oneshot::Receiver<()>>>,
    held: RefCell<Option<(SyncTable, oneshot::Receiver<Vec<Value>>)>>,
}

/// A server that answers the store's reads like PostgREST does, and records each read.
#[derive(Clone, Default)]
pub struct Fake(pub Rc<FakeInner>);

impl Fake {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set(&self, table: SyncTable, rows: Vec<Value>) {
        self.0.tables.borrow_mut().insert(table, rows);
    }

    pub fn edit(&self, table: SyncTable, f: impl FnOnce(&mut Vec<Value>)) {
        f(self.0.tables.borrow_mut().entry(table).or_default());
    }

    pub fn graves(&self, table: SyncTable, graves: &[(&str, &str)]) {
        self.0.graves.borrow_mut().insert(
            table,
            graves
                .iter()
                .map(|(id, at)| (id.to_string(), at.to_string()))
                .collect(),
        );
    }

    pub fn whole_only(&self, table: SyncTable) {
        self.0.whole_only.borrow_mut().insert(table);
    }

    pub fn feed(&self, change: AccessChange) {
        self.0.feed.borrow_mut().push(change);
    }

    pub fn reads(&self) -> Vec<ReadInput> {
        self.0.reads.borrow().clone()
    }

    pub fn clear_reads(&self) {
        self.0.reads.borrow_mut().clear();
    }

    /// Whether a read of \`table\` asked for \`id\` by id.
    pub fn read_by_id(&self, table: SyncTable, id: &str) -> usize {
        self.0
            .reads
            .borrow()
            .iter()
            .filter(|r| {
                r.table == table
                    && r.ids
                        .as_ref()
                        .is_some_and(|ids| ids.iter().any(|i| i == id))
            })
            .count()
    }

    pub fn go_offline(&self) {
        self.0.offline.set(true);
    }

    pub fn go_online(&self) {
        self.0.offline.set(false);
    }

    pub fn refuse_reads(&self, message: Option<&str>) {
        *self.0.refuse.borrow_mut() = message.map(str::to_string);
    }

    /// Hold the closed tasks' read; send on the answer to let it through.
    pub fn hold_rest(&self) -> oneshot::Sender<()> {
        let (tx, rx) = oneshot::channel();
        *self.0.rest_gate.borrow_mut() = Some(rx);
        tx
    }

    /// Hold the next read of \`table\`; send rows on the answer to answer it with them.
    pub fn hold_read(&self, table: SyncTable) -> oneshot::Sender<Vec<Value>> {
        let (tx, rx) = oneshot::channel();
        *self.0.held.borrow_mut() = Some((table, rx));
        tx
    }

    /// The ids the create op made, in order.
    pub fn created(&self) -> Vec<String> {
        self.0.created.borrow().clone()
    }

    pub fn status_calls(&self) -> Vec<(String, String)> {
        self.0.status_calls.borrow().clone()
    }

    /// The statuses the status op set, in order.
    pub fn statuses(&self) -> Vec<String> {
        self.0
            .status_calls
            .borrow()
            .iter()
            .map(|(_, s)| s.clone())
            .collect()
    }

    /// How many rows of `table` the server holds under `id`.
    pub fn count(&self, table: SyncTable, id: &str) -> usize {
        self.0
            .tables
            .borrow()
            .get(&table)
            .map_or(0, |rows| rows.iter().filter(|r| s(r, "id") == id).count())
    }

    /// A field of a row the server holds.
    pub fn field(&self, table: SyncTable, id: &str, key: &str) -> Option<String> {
        self.0.tables.borrow().get(&table).and_then(|rows| {
            rows.iter()
                .find(|r| s(r, "id") == id)
                .map(|r| s(r, key).to_string())
        })
    }

    /// Hold the next status op's request until `Held::let_through` (or `fail`, a lost
    /// connection) (`holdNextStatus`).
    pub fn hold_next_status(&self) -> Held {
        let (tx, rx) = oneshot::channel();
        *self.0.status_gate.borrow_mut() = Some(rx);
        Held(Some(tx))
    }

    fn fail(&self) -> Result<(), ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        if let Some(why) = self.0.refuse.borrow().clone() {
            return Err(ServerError::Refused(why));
        }
        Ok(())
    }
}

/// A held status op.
pub struct Held(Option<oneshot::Sender<bool>>);

impl Held {
    pub fn let_through(&mut self) {
        if let Some(tx) = self.0.take() {
            let _ = tx.send(true);
        }
    }

    pub fn fail(&mut self) {
        if let Some(tx) = self.0.take() {
            let _ = tx.send(false);
        }
    }
}

fn newest(stamps: impl Iterator<Item = String>) -> Option<String> {
    stamps.filter(|s| !s.is_empty()).max()
}

impl TasksServer for Fake {
    async fn read(&self, input: ReadInput) -> Result<CollectionRead<Value>, ServerError> {
        if input.part == Some(Part::Rest) {
            let gate = self.0.rest_gate.borrow_mut().take();
            if let Some(gate) = gate {
                let _ = gate.await;
            }
        }
        let held = {
            let mut held = self.0.held.borrow_mut();
            match held.take() {
                Some((table, rx)) if table == input.table => Some(rx),
                other => {
                    *held = other;
                    None
                }
            }
        };
        if let Some(rx) = held {
            let rows = rx.await.unwrap_or_default();
            let max = newest(rows.iter().map(|r| s(r, "updated_at").to_string()));
            return Ok(CollectionRead {
                rows,
                deleted: vec![],
                max_updated_at: max,
                truncated: None,
                whole: false,
            });
        }
        self.fail()?;
        self.0.reads.borrow_mut().push(input.clone());
        let all = self
            .0
            .tables
            .borrow()
            .get(&input.table)
            .cloned()
            .unwrap_or_default();
        if input.since.is_some() && self.0.whole_only.borrow().contains(&input.table) {
            let live: Vec<Value> = all.into_iter().filter(|r| !is_deleted(r)).collect();
            let max = newest(live.iter().map(|r| s(r, "updated_at").to_string()));
            return Ok(CollectionRead {
                rows: live,
                deleted: vec![],
                max_updated_at: max,
                truncated: None,
                whole: true,
            });
        }
        let rows: Vec<Value> = if let Some(ids) = &input.ids {
            all.into_iter()
                .filter(|r| ids.iter().any(|i| i == s(r, "id")) && !is_deleted(r))
                .collect()
        } else if let Some(since) = &input.since {
            all.into_iter()
                .filter(|r| s(r, "updated_at") >= since.as_str())
                .collect()
        } else {
            let live = all.into_iter().filter(|r| !is_deleted(r));
            match (input.table, input.part) {
                (SyncTable::Tasks, Some(part)) => live
                    .filter(|r| {
                        let open = matches!(s(r, "status_category"), "todo" | "in_progress");
                        open == (part == Part::Open)
                    })
                    .collect(),
                _ => live.collect(),
            }
        };
        let buried: Vec<(String, String)> = match (&input.since, &input.ids) {
            (Some(since), None) => self
                .0
                .graves
                .borrow()
                .get(&input.table)
                .map(|g| g.iter().filter(|(_, at)| at >= since).cloned().collect())
                .unwrap_or_default(),
            _ => vec![],
        };
        let max = newest(
            rows.iter()
                .map(|r| s(r, "updated_at").to_string())
                .chain(buried.iter().map(|(_, at)| at.clone())),
        );
        let mut deleted: Vec<String> = rows
            .iter()
            .filter(|r| is_deleted(r))
            .map(|r| s(r, "id").to_string())
            .collect();
        deleted.extend(buried.into_iter().map(|(id, _)| id));
        Ok(CollectionRead {
            rows: rows.into_iter().filter(|r| !is_deleted(r)).collect(),
            deleted,
            max_updated_at: max,
            truncated: None,
            whole: false,
        })
    }

    async fn ids(&self, _workspace_id: &str, table: SyncTable) -> Result<IdsResult, ServerError> {
        self.fail()?;
        self.0.ids_calls.set(self.0.ids_calls.get() + 1);
        let ids = self
            .0
            .tables
            .borrow()
            .get(&table)
            .map(|rows| {
                rows.iter()
                    .filter(|r| !is_deleted(r))
                    .map(|r| s(r, "id").to_string())
                    .collect()
            })
            .unwrap_or_default();
        Ok(IdsResult {
            ids,
            complete: !self.0.ids_incomplete.get(),
        })
    }

    async fn access_changes(
        &self,
        _workspace_id: &str,
        since: Option<String>,
    ) -> Result<AccessResult, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        self.0.access_calls.borrow_mut().push(since.clone());
        let mut sorted = self.0.feed.borrow().clone();
        sorted.sort_by(|a, b| a.changed_at.cmp(&b.changed_at));
        let Some(since) = since else {
            return Ok(AccessResult {
                changes: vec![],
                max_changed_at: sorted.last().map(|c| c.changed_at.clone()),
                supported: true,
            });
        };
        let changes: Vec<AccessChange> = sorted
            .into_iter()
            .filter(|c| c.changed_at >= since)
            .collect();
        Ok(AccessResult {
            max_changed_at: changes.last().map(|c| c.changed_at.clone()),
            changes,
            supported: true,
        })
    }

    /// `tasks_op_create`: idempotent on a resent id (the row it holds comes back).
    async fn create_task(&self, _workspace_id: &str, task: &Value) -> Result<Value, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let id = s(task, "id").to_string();
        let held = self
            .0
            .tables
            .borrow()
            .get(&SyncTable::Tasks)
            .and_then(|rows| rows.iter().find(|r| s(r, "id") == id).cloned());
        if let Some(existing) = held {
            return Ok(existing);
        }
        let saved = with(task.clone(), json!({ "updated_at": at(30) }));
        self.edit(SyncTable::Tasks, |rows| rows.push(saved.clone()));
        self.0.created.borrow_mut().push(id);
        Ok(saved)
    }

    /// `tasks_op_set_status`: "done" or "todo"; a task it doesn't hold is refused.
    async fn set_status(&self, _workspace_id: &str, op: &StatusOp) -> Result<Value, ServerError> {
        let gate = self.0.status_gate.borrow_mut().take();
        if let Some(gate) = gate {
            if !gate.await.unwrap_or(false) {
                return Err(ServerError::Network);
            }
        }
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let exists = self.count(SyncTable::Tasks, &op.task_id) > 0;
        if !exists {
            return Err(ServerError::Refused("No such task.".into()));
        }
        self.0
            .status_calls
            .borrow_mut()
            .push((op.task_id.clone(), op.status.clone()));
        let n = self.0.status_calls.borrow().len();
        let word = if op.status == "done" { "done" } else { "todo" };
        let mut saved = Value::Null;
        self.edit(SyncTable::Tasks, |rows| {
            if let Some(row) = rows.iter_mut().find(|r| s(r, "id") == op.task_id) {
                *row = with(
                    row.clone(),
                    json!({ "status": word, "status_category": word, "updated_at": at(31 + n as u32) }),
                );
                saved = row.clone();
            }
        });
        Ok(saved)
    }

    /// `tasks_op_queue_add`: my queue (the store's tests don't read it).
    async fn queue_add(
        &self,
        _workspace_id: &str,
        _task_id: &str,
    ) -> Result<Vec<Value>, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        Ok(vec![])
    }

    /// Every live task whose title has every word (the server's \`tasks_search\`).
    async fn search(
        &self,
        _workspace_id: &str,
        query: &str,
        _limit: usize,
    ) -> Result<SearchResult, ServerError> {
        self.fail()?;
        self.0.search_calls.set(self.0.search_calls.get() + 1);
        let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        let ids = self
            .0
            .tables
            .borrow()
            .get(&SyncTable::Tasks)
            .map(|rows| {
                rows.iter()
                    .filter(|t| !is_deleted(t))
                    .filter(|t| {
                        let title = s(t, "title").to_lowercase();
                        words.iter().all(|w| title.contains(w.as_str()))
                    })
                    .map(|t| s(t, "id").to_string())
                    .collect()
            })
            .unwrap_or_default();
        Ok(SearchResult {
            ids,
            supported: true,
        })
    }
}

pub type TestStore = Store<Fake>;

/// A device copy in a folder of its own.
pub fn copies() -> (TempDir, Rc<DeviceCopies>) {
    let dir = tempfile::tempdir().unwrap();
    let copies = Rc::new(DeviceCopies::open(dir.path().to_path_buf()));
    (dir, copies)
}

/// The tests' timing: writes at once, no throttle, a slow retry.
pub fn timing() -> Timing {
    Timing {
        persist_ms: 0,
        throttle_ms: 0,
        retry_ms: 60_000,
        ..Timing::default()
    }
}

pub fn options(copies: &Rc<DeviceCopies>, timing: Timing) -> StoreOptions {
    StoreOptions {
        copies: Some(copies.clone()),
        timing,
        tz: TimeZone::UTC,
        clock: None,
    }
}

/// A store a late write can reach (`Store::shared`).
pub fn new_store(server: &Fake, copies: &Rc<DeviceCopies>, timing: Timing) -> Rc<TestStore> {
    Store::shared(server.clone(), ME, WS, options(copies, timing))
}

/// A store, held (\`makeStore\`).
pub fn make_store(
    server: &Fake,
    copies: &Rc<DeviceCopies>,
) -> (Rc<TestStore>, moduo_sync_kernel::registry::Hold) {
    let store = new_store(server, copies, timing());
    let hold = store.acquire();
    (store, hold)
}

/// Everything the store was asked to do is done (\`settled\`).
pub async fn settled(store: &TestStore) {
    store.run().await;
}

/// Settled, and the device copy written.
pub async fn persisted(store: &TestStore) {
    settled(store).await;
    store.persist_now();
    store.when_persisted().await;
}

pub fn task_ids(snap: &Snapshot) -> Vec<String> {
    snap.tasks.iter().map(|t| t.id.clone()).collect()
}

pub fn sorted(mut v: Vec<String>) -> Vec<String> {
    v.sort();
    v
}

/// A task's status category as shown (overlays on top).
pub fn category_of(store: &TestStore, id: &str) -> Option<String> {
    store
        .snapshot()
        .tasks
        .iter()
        .find(|t| t.id == id)
        .and_then(|t| t.status_category.map(|c| c.as_str().to_string()))
}

/// A task's status as shown.
pub fn status_of(store: &TestStore, id: &str) -> Option<String> {
    store
        .snapshot()
        .tasks
        .iter()
        .find(|t| t.id == id)
        .map(|t| t.status.as_str().to_string())
}

/// What waits in the store's outbox: a status entry's status, else its kind.
pub fn waiting_kinds(store: &TestStore) -> Vec<String> {
    store
        .outbox()
        .iter()
        .map(|e| match e {
            OutboxEntry::Status { status, .. } => status.clone(),
            OutboxEntry::Create { .. } => "create".into(),
        })
        .collect()
}

/// The entries the device copy keeps waiting.
pub async fn copied_outbox(copies: &Rc<DeviceCopies>, user: &str, ws: &str) -> Vec<OutboxEntry> {
    let copy = copies.read(user, ws).await.unwrap().unwrap_or_default();
    copy.outbox
        .iter()
        .filter_map(OutboxEntry::from_row)
        .collect()
}

pub fn title_of(store: &TestStore, id: &str) -> Option<String> {
    store
        .snapshot()
        .tasks
        .iter()
        .find(|t| t.id == id)
        .map(|t| t.title.clone())
}

pub async fn copy_keys(copies: &Rc<DeviceCopies>) -> Vec<String> {
    let mut keys = CopyStore::<OutboxRow>::keys(&**copies).await.unwrap();
    keys.sort();
    keys
}

/// The ids a table holds in the device copy.
pub async fn copied_ids(
    copies: &Rc<DeviceCopies>,
    user: &str,
    ws: &str,
    table: &str,
) -> Vec<String> {
    let copy = copies.read(user, ws).await.unwrap().unwrap_or_default();
    copy.tables
        .get(table)
        .map(|t| t.rows.iter().map(|r| r.id.clone()).collect())
        .unwrap_or_default()
}

/// Something waiting to sync, written straight into the copy (the store's outbox is NT-8).
pub async fn seed_waiting(copies: &Rc<DeviceCopies>, user: &str, ws: &str, id: &str) {
    copies
        .write(
            user,
            ws,
            CopyWrite {
                outbox: Some(vec![OutboxRow {
                    id: id.into(),
                    json: "{}".into(),
                }]),
                ..CopyWrite::default()
            },
        )
        .await
        .unwrap();
}

/// One person's stores and their lifecycle (\`workspaceStore\`, \`attachSyncUser\`, …).
pub struct People {
    pub registry: Rc<RefCell<StoreRegistry<TestStore, usize>>>,
    pub lifecycle: Rc<PersonLifecycle<TestStore, usize, OutboxRow, Rc<DeviceCopies>>>,
    pub server: Fake,
    pub copies: Rc<DeviceCopies>,
}

impl People {
    pub fn new(server: &Fake, copies: &Rc<DeviceCopies>) -> Self {
        let registry = Rc::new(RefCell::new(StoreRegistry::new()));
        let lifecycle = PersonLifecycle::new(LifecycleOptions {
            registry: registry.clone(),
            scope_of: Box::new(|_| 0),
            copies: copies.clone(),
            waiting: Box::new(|s: &TestStore| s.waiting_entries()),
            handled: Some(Box::new(|s: &TestStore| s.handled_ids())),
            counted: None,
        });
        Self {
            registry,
            lifecycle,
            server: server.clone(),
            copies: copies.clone(),
        }
    }

    pub fn store(&self, user: &str, ws: &str) -> Rc<TestStore> {
        let (server, copies) = (self.server.clone(), self.copies.clone());
        let (u, w) = (user.to_string(), ws.to_string());
        self.registry.borrow_mut().get(0, user, ws, move || {
            Store::shared(server, &u, &w, options(&copies, timing()))
        })
    }
}
