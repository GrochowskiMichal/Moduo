//! The NT-12 commands' test kit: a stateful fake server (the store's reads and the commands' op
//! calls in one, as the TS tests' `fakeServer` is), a real store wired to it, and a notifier that
//! records each toast and Undo.
//!
//! The trap it exists for: the TS tests hold the queued capture's create (or the queued check-off's
//! status op) until released, so a command runs while the outbox is mid-flush. The gates here do
//! the same, and nothing runs on its own: a test spawns the flush and yields.

#![allow(dead_code)]

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use futures_channel::oneshot;
use jiff::tz::TimeZone;
use moduo_contracts::task_rows::{task_patch_to_columns, TaskFieldPatch};
use moduo_sync_kernel::collection::CollectionRead;
use moduo_sync_kernel::registry::Hold;
use moduo_tasks_commands::{
    CommandContext, CommandServer, ImportOp, Notifier, TaskCommands, Toast, Undo,
};
use moduo_tasks_store::focus_run::{focus_run_row_to_model, FocusRun, FocusRunOp};
use moduo_tasks_store::reads::{AccessResult, IdsResult, Part, ReadInput, SearchResult, SyncTable};
use moduo_tasks_store::store::{
    OutboxEntry, ServerError, StatusOp, Store, StoreOptions, TasksServer, Timing,
};
use moduo_tasks_store::time::{
    time_entry_row_to_model, TaskTimeEntry, TaskTimeResult, TrackTimeInput,
};
use serde_json::{json, Map, Value};

pub const WS: &str = "w1";
pub const ME: &str = "u1";
pub const OLD: &str = "2026-10-20T08:00:00.000000+00:00";

/// `over` laid on `row`.
pub fn with(mut row: Value, over: Value) -> Value {
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    row
}

/// A task in p1 (`task(id, title)` of the TS tests), as the server holds it.
pub fn task(id: &str, title: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "number": null, "owner_id": ME, "assignee_id": ME,
        "creator_unknown": false, "bucket_id": "p1", "parent_id": null, "title": title,
        "description": "", "due_date": null, "due_on": null, "due_time": null,
        "scheduled_at": null, "duration_minutes": null, "time_spent_seconds": 0,
        "recurrence": null, "energy_level": null, "priority": null, "status": "todo",
        "status_id": null, "status_category": "todo", "completed_at": null,
        "completed_by": null, "committed_for": null, "commit_order": null,
        "reschedule_count": 0, "position": id, "created_at": OLD, "updated_at": OLD,
        "deleted_at": null,
    })
}

pub fn bucket(id: &str, system: bool) -> Value {
    json!({
        "id": id, "workspace_id": WS, "owner_id": ME, "name": if system { "Inbox" } else { id },
        "is_system": system, "group_label": null, "position": id, "created_at": OLD,
        "updated_at": OLD, "deleted_at": null,
    })
}

fn s<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

#[derive(Default)]
pub struct FakeInner {
    pub tables: RefCell<HashMap<SyncTable, Vec<Value>>>,
    clock: Cell<u32>,
    /// Every write op, in order: `status done @m`, `update {"position":"z"}`, `create Title`.
    pub log: RefCell<Vec<String>>,
    /// Every op that reached the server for a task it doesn't have.
    pub refusals: RefCell<Vec<String>>,
    create_gate: RefCell<Option<oneshot::Receiver<()>>>,
    status_gate: RefCell<Option<oneshot::Receiver<()>>>,
    pub offline: Cell<bool>,
    pub update_calls: Cell<usize>,
    pub op_update_calls: Cell<usize>,
    pub status_calls: Cell<usize>,
    /// NT-48: what the template ops answer (an apply or a duplicate), and each patch sent.
    pub template_answer: RefCell<Option<Value>>,
    pub template_patches: RefCell<Vec<Value>>,
    pub can_copy: Cell<bool>,
    /// NT-50: every import op (its rpc name and arguments), in order.
    pub import_ops: RefCell<Vec<(String, Value)>>,
    /// NT-56: my Focus runs (`focus_runs` rows), the time entries and every time write sent.
    pub runs: RefCell<Vec<Value>>,
    pub entries: RefCell<Vec<Value>>,
    pub time_writes: RefCell<Vec<TrackTimeInput>>,
}

/// The server: the store reads it, the commands write it.
#[derive(Clone, Default)]
pub struct Fake(pub Rc<FakeInner>);

impl Fake {
    /// Inbox, p1 and p2, and `tasks`.
    pub fn new(tasks: Vec<Value>) -> Self {
        let fake = Fake::default();
        fake.0.tables.borrow_mut().insert(
            SyncTable::Buckets,
            vec![
                bucket("inbox", true),
                bucket("p1", false),
                bucket("p2", false),
            ],
        );
        fake.0.tables.borrow_mut().insert(SyncTable::Tasks, tasks);
        fake
    }

    /// Hold the first create without a parent (the queued capture being flushed).
    pub fn hold_first_create(&self) -> oneshot::Sender<()> {
        let (tx, rx) = oneshot::channel();
        *self.0.create_gate.borrow_mut() = Some(rx);
        tx
    }

    /// Hold the first status op (the queued check-off being flushed).
    pub fn hold_first_status(&self) -> oneshot::Sender<()> {
        let (tx, rx) = oneshot::channel();
        *self.0.status_gate.borrow_mut() = Some(rx);
        tx
    }

    pub fn row(&self, id: &str) -> Option<Value> {
        self.0
            .tables
            .borrow()
            .get(&SyncTable::Tasks)
            .and_then(|rows| rows.iter().find(|r| s(r, "id") == id).cloned())
    }

    pub fn field(&self, id: &str, key: &str) -> String {
        self.row(id)
            .map(|r| s(&r, key).to_string())
            .unwrap_or_default()
    }

    pub fn tasks(&self) -> Vec<Value> {
        self.0
            .tables
            .borrow()
            .get(&SyncTable::Tasks)
            .cloned()
            .unwrap_or_default()
    }

    /// NT-56: my Focus runs, oldest first.
    pub fn runs(&self) -> Vec<Value> {
        self.0.runs.borrow().clone()
    }

    /// NT-56: the time entries on a task, oldest first.
    pub fn entries_of(&self, task_id: &str) -> Vec<Value> {
        self.0
            .entries
            .borrow()
            .iter()
            .filter(|e| s(e, "task_id") == task_id)
            .cloned()
            .collect()
    }

    /// NT-56: an entry the server already holds.
    pub fn add_entry(&self, row: Value) {
        self.0.entries.borrow_mut().push(row);
    }

    /// NT-56: time passes on the server: every run started `seconds` earlier.
    pub fn age_runs(&self, seconds: i64) {
        for r in self.0.runs.borrow_mut().iter_mut() {
            for key in ["started_at", "phase_started_at", "control_at", "seen_at"] {
                if let Ok(at) = s(r, key).parse::<jiff::Timestamp>() {
                    let back = at - jiff::SignedDuration::from_secs(seconds);
                    r[key] = json!(moduo_contracts::task_rows::iso_string(back));
                }
            }
        }
    }

    /// NT-48: one template op, logged; its answer is `template_answer`.
    fn template_op(
        &self,
        line: String,
    ) -> Result<moduo_tasks_store::templates::TemplateApplied, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        self.0.log.borrow_mut().push(line);
        let raw = self.0.template_answer.borrow().clone().unwrap_or(json!({}));
        Ok(moduo_tasks_store::templates::TemplateApplied { raw })
    }

    pub fn log(&self) -> Vec<String> {
        self.0.log.borrow().clone()
    }

    pub fn refusals(&self) -> Vec<String> {
        self.0.refusals.borrow().clone()
    }

    fn stamp(&self) -> String {
        self.0.clock.set(self.0.clock.get() + 1);
        let n = self.0.clock.get();
        format!("2026-10-20T09:{:02}:{:02}.000000+00:00", n / 60, n % 60)
    }

    /// Checked as the request arrives, as the server would.
    fn known(&self, id: &str, what: &str) -> Result<(), ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        if self.row(id).is_none() {
            self.0.refusals.borrow_mut().push(format!("{what} {id}"));
            return Err(ServerError::Refused("Task not found.".into()));
        }
        Ok(())
    }

    fn write(&self, id: &str, patch: Map<String, Value>) -> Value {
        let stamp = self.stamp();
        let mut out = Value::Null;
        if let Some(rows) = self.0.tables.borrow_mut().get_mut(&SyncTable::Tasks) {
            if let Some(row) = rows.iter_mut().find(|r| s(r, "id") == id) {
                let mut next = with(row.clone(), Value::Object(patch));
                next["updated_at"] = json!(stamp);
                *row = next.clone();
                out = next;
            }
        }
        out
    }

    fn columns(patch: &TaskFieldPatch) -> Map<String, Value> {
        let mut cols = task_patch_to_columns(patch, "");
        cols.remove("updated_at");
        if let Some(Some(c)) = patch.status_category {
            cols.insert("status_category".into(), json!(c.as_str()));
        }
        if let Some(id) = &patch.status_id {
            cols.insert("status_id".into(), json!(id));
        }
        cols
    }
}

async fn ticks_inner() {
    for _ in 0..3 {
        tokio::task::yield_now().await;
    }
}

impl TasksServer for Fake {
    async fn read(&self, input: ReadInput) -> Result<CollectionRead<Value>, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let all = self
            .0
            .tables
            .borrow()
            .get(&input.table)
            .cloned()
            .unwrap_or_default();
        let live = all.into_iter().filter(|r| s(r, "deleted_at").is_empty());
        let rows: Vec<Value> = match (&input.ids, input.table, input.part) {
            (Some(ids), _, _) => live
                .filter(|r| ids.iter().any(|i| i == s(r, "id")))
                .collect(),
            (None, SyncTable::Tasks, Some(part)) => live
                .filter(|r| {
                    let open = matches!(s(r, "status_category"), "todo" | "in_progress");
                    open == (part == Part::Open)
                })
                .collect(),
            _ => live.collect(),
        };
        let max = rows
            .iter()
            .map(|r| s(r, "updated_at").to_string())
            .filter(|x| !x.is_empty())
            .max();
        Ok(CollectionRead {
            rows,
            deleted: vec![],
            max_updated_at: max,
            truncated: None,
            whole: false,
        })
    }

    async fn ids(&self, _ws: &str, table: SyncTable) -> Result<IdsResult, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let ids = self
            .0
            .tables
            .borrow()
            .get(&table)
            .map(|rows| {
                rows.iter()
                    .filter(|r| s(r, "deleted_at").is_empty())
                    .map(|r| s(r, "id").to_string())
                    .collect()
            })
            .unwrap_or_default();
        Ok(IdsResult {
            ids,
            complete: true,
        })
    }

    async fn access_changes(
        &self,
        _ws: &str,
        _since: Option<String>,
    ) -> Result<AccessResult, ServerError> {
        Ok(AccessResult {
            changes: vec![],
            max_changed_at: None,
            supported: true,
        })
    }

    async fn search(
        &self,
        _ws: &str,
        _q: &str,
        _limit: usize,
    ) -> Result<SearchResult, ServerError> {
        Ok(SearchResult {
            ids: vec![],
            supported: true,
        })
    }

    async fn create_task(&self, _ws: &str, task: &Value) -> Result<Value, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        // The first create waits for its gate (the capture being flushed); a later subtask's
        // create checks its parent exists.
        let parent = s(task, "parent_id").to_string();
        let gate = self.0.create_gate.borrow_mut().take();
        if let Some(gate) = gate {
            let _ = gate.await;
        } else if !parent.is_empty() {
            self.known(&parent, "subtask of")?;
        }
        let id = s(task, "id").to_string();
        if let Some(held) = self.row(&id) {
            return Ok(held);
        }
        let saved = with(task.clone(), json!({ "updated_at": self.stamp() }));
        self.0
            .tables
            .borrow_mut()
            .entry(SyncTable::Tasks)
            .or_default()
            .push(saved.clone());
        self.0
            .log
            .borrow_mut()
            .push(format!("create {}", s(task, "title")));
        Ok(saved)
    }

    async fn set_status(&self, _ws: &str, op: &StatusOp) -> Result<Value, ServerError> {
        self.0.status_calls.set(self.0.status_calls.get() + 1);
        let gate = self.0.status_gate.borrow_mut().take();
        if let Some(gate) = gate {
            let _ = gate.await;
        }
        self.known(&op.task_id, "status")?;
        ticks_inner().await;
        let category = match op.status.as_str() {
            "done" => "done",
            "in_progress" => "in_progress",
            "backlog" => "backlog",
            "wont_do" => "wont_do",
            _ => "todo",
        };
        let legacy = match category {
            "done" => "done",
            "in_progress" => "in_progress",
            _ => "todo",
        };
        self.0.log.borrow_mut().push(format!(
            "status {}{}",
            op.status,
            op.position
                .as_ref()
                .map(|p| format!(" @{p}"))
                .unwrap_or_default()
        ));
        let mut patch = Map::new();
        patch.insert("status".into(), json!(legacy));
        patch.insert("status_category".into(), json!(category));
        if let Some(p) = &op.position {
            patch.insert("position".into(), json!(p));
        }
        Ok(self.write(&op.task_id, patch))
    }

    async fn queue_add(&self, _ws: &str, _task_id: &str) -> Result<Vec<Value>, ServerError> {
        Ok(vec![])
    }
}

impl CommandServer for Fake {
    /// NT-56: `focus_op_run_*` and "my latest run", as the SQL does them (one person's runs).
    async fn focus_run(&self, op: FocusRunOp) -> Result<Option<FocusRun>, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let now = moduo_contracts::task_rows::iso_string(jiff::Timestamp::now());
        let apply = |row: &mut Value, state: &Value| {
            if let Value::Object(st) = state {
                for (k, v) in st {
                    row[k] = v.clone();
                }
            }
        };
        let mut runs = self.0.runs.borrow_mut();
        let row = match op {
            FocusRunOp::Latest => runs.last().cloned(),
            FocusRunOp::Start {
                workspace_id,
                device,
                mode,
                state,
            } => {
                for r in runs.iter_mut().filter(|r| s(r, "status") != "ended") {
                    r["status"] = json!("ended");
                    r["ended_at"] = json!(now);
                    r["paused_at"] = Value::Null;
                }
                let mut row = json!({
                    "id": format!("00000000-0000-4000-8000-{:012}", runs.len() + 1),
                    "workspace_id": workspace_id, "user_id": ME, "status": "running",
                    "mode": mode.as_str(), "started_at": now, "ended_at": null,
                    "now_task_id": null, "phase": "work", "phase_started_at": now,
                    "phase_seconds": null, "paused_at": null, "blocks_completed": 0,
                    "focused_seconds": 0, "done_task_ids": [], "device_id": device,
                    "control_at": now, "seen_at": now,
                });
                apply(&mut row, &state);
                runs.push(row.clone());
                Some(row)
            }
            FocusRunOp::Save {
                run_id,
                device,
                take,
                state,
            } => runs.iter_mut().find(|r| s(r, "id") == run_id).map(|r| {
                if s(r, "status") == "ended" || (s(r, "device_id") != device && !take) {
                    return r.clone();
                }
                apply(r, &state);
                if s(r, "device_id") != device {
                    r["control_at"] = json!(now);
                }
                r["device_id"] = json!(device);
                r["seen_at"] = json!(now);
                r.clone()
            }),
            FocusRunOp::End {
                run_id,
                device,
                mut state,
            } => runs.iter_mut().find(|r| s(r, "id") == run_id).map(|r| {
                if s(r, "status") == "ended" {
                    return r.clone();
                }
                if let Value::Object(st) = &mut state {
                    st.remove("status");
                }
                apply(r, &state);
                r["status"] = json!("ended");
                r["ended_at"] = json!(now);
                r["paused_at"] = Value::Null;
                r["device_id"] = json!(device);
                r["seen_at"] = json!(now);
                r.clone()
            }),
        };
        Ok(row.as_ref().and_then(focus_run_row_to_model))
    }

    /// NT-56: `tasks_op_track_time`, small: entries per task, a client key counted once, the
    /// task's total the sum of its entries.
    async fn track_time(&self, input: &TrackTimeInput) -> Result<TaskTimeResult, ServerError> {
        use moduo_contracts::vocab::{TaskTimeAction as A, TaskTimeStatus};
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        self.0.time_writes.borrow_mut().push(input.clone());
        let id = input.task_id.clone();
        let answer = |status, entry_id: Option<String>, total: Option<i64>| TaskTimeResult {
            status,
            task_id: id.clone(),
            entry_id,
            total_seconds: total,
            my_seconds: total,
            my_waiting_seconds: total.map(|_| 0),
        };
        let Some(row) = self.row(&id) else {
            let action = input.action.as_str();
            self.0.refusals.borrow_mut().push(format!("{action} {id}"));
            return Ok(answer(TaskTimeStatus::Gone, None, None));
        };
        ticks_inner().await;
        let before = row["time_spent_seconds"].as_i64().unwrap_or(0);
        let keyed = !matches!(input.action, A::Undo | A::Edit | A::Remove);
        if let (true, Some(key)) = (keyed, &input.key) {
            let held = self
                .entries_of(&id)
                .into_iter()
                .find(|e| s(e, "client_key") == key);
            if let Some(e) = held {
                return Ok(answer(
                    TaskTimeStatus::Duplicate,
                    Some(s(&e, "id").to_string()),
                    Some(before),
                ));
            }
        }
        let now = moduo_contracts::task_rows::iso_string(jiff::Timestamp::now());
        let seconds = input.seconds.unwrap_or(0.).round() as i64;
        let made = format!("entry-{}", self.0.time_writes.borrow().len());
        let (entry_id, delta) = {
            let mut entries = self.0.entries.borrow_mut();
            let row = |kind: &str, seconds: i64| {
                json!({
                    "id": made, "task_id": id, "kind": kind, "seconds": seconds,
                    "started_at": null, "ended_at": input.ended_at, "entry_on": input.on,
                    "note": input.note, "reason": input.reason, "run_id": input.run_id,
                    "client_key": input.key, "created_at": now,
                })
            };
            let secs_of = |e: &Value| e["seconds"].as_f64().unwrap_or(0.) as i64;
            let delta = match input.action {
                A::Focus => {
                    entries.push(row("focus", seconds));
                    seconds
                }
                A::Waiting => {
                    entries.push(row("waiting", seconds));
                    seconds
                }
                A::Add => {
                    entries.push(row("manual", seconds));
                    seconds
                }
                A::Adjust => {
                    entries.push(row("adjustment", seconds));
                    seconds
                }
                A::SetTotal => {
                    entries.push(row("adjustment", seconds - before));
                    seconds - before
                }
                A::Edit => {
                    let target = input.entry_id.clone().unwrap_or_default();
                    let Some(e) = entries.iter_mut().find(|e| s(e, "id") == target) else {
                        return Ok(answer(TaskTimeStatus::Noop, None, None));
                    };
                    if let Some(on) = &input.on {
                        e["entry_on"] = json!(on);
                    }
                    if let Some(note) = &input.note {
                        e["note"] = if note.is_empty() {
                            Value::Null
                        } else {
                            json!(note)
                        };
                    }
                    let old = secs_of(e);
                    if input.seconds.is_some() {
                        e["seconds"] = json!(seconds);
                    }
                    secs_of(e) - old
                }
                A::Remove | A::Undo => {
                    let target = input.entry_id.clone().unwrap_or_default();
                    let old: i64 = entries
                        .iter()
                        .filter(|e| s(e, "id") == target)
                        .map(secs_of)
                        .sum();
                    entries.retain(|e| s(e, "id") != target);
                    -old
                }
            };
            let entry_id = match input.action {
                A::Edit | A::Remove | A::Undo => input.entry_id.clone(),
                _ => Some(made.clone()),
            };
            (entry_id, delta)
        };
        let total = (before + delta).max(0);
        self.0
            .log
            .borrow_mut()
            .push(format!("time {} {id} {total}", input.action.as_str()));
        let mut m = Map::new();
        m.insert("time_spent_seconds".into(), json!(total));
        self.write(&id, m);
        Ok(answer(TaskTimeStatus::Saved, entry_id, Some(total)))
    }

    /// NT-56: your own entries on a task, newest first.
    async fn time_entries(
        &self,
        _ws: &str,
        task_id: &str,
    ) -> Result<Vec<TaskTimeEntry>, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let mut rows = self.entries_of(task_id);
        rows.reverse();
        Ok(rows.iter().filter_map(time_entry_row_to_model).collect())
    }

    /// The import engine, small: a run makes projects and tasks (tagged with the run) and its Undo
    /// deletes the tasks it made.
    async fn import_op(&self, ws: &str, op: ImportOp) -> Result<Value, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let args = op.args(ws);
        self.0
            .import_ops
            .borrow_mut()
            .push((op.rpc_name().into(), args.clone()));
        let stamp = self.stamp();
        let mut tables = self.0.tables.borrow_mut();
        Ok(match op {
            ImportOp::Begin { .. } => json!({ "id": "run-1" }),
            ImportOp::ProjectCreate { project, .. } => {
                let row = with(
                    bucket(s(&project, "id"), false),
                    json!({ "name": project["name"], "updated_at": stamp, "import_id": "run-1" }),
                );
                tables.entry(SyncTable::Buckets).or_default().push(row);
                project
            }
            ImportOp::TaskCreateWith { task: sent, .. } => {
                let rows = tables.entry(SyncTable::Tasks).or_default();
                let key = sent["imported_from"].clone();
                match rows
                    .iter_mut()
                    .find(|r| r["imported_from"] == key && !key.is_null())
                {
                    Some(r) => {
                        let next = with(r.clone(), sent);
                        *r = with(next, json!({ "updated_at": stamp }));
                        json!({ "action": "updated", "task": r.clone() })
                    }
                    None => {
                        let row = with(task("", ""), sent.clone());
                        let row = with(
                            row,
                            json!({ "updated_at": stamp, "position": sent["position"], "import_id": "run-1" }),
                        );
                        rows.push(row.clone());
                        json!({ "action": "created", "task": row })
                    }
                }
            }
            ImportOp::Finish { .. } => {
                let made = tables.get(&SyncTable::Tasks).map_or(0, |r| {
                    r.iter().filter(|r| r["import_id"] == "run-1").count()
                });
                json!({ "tasks_created": made, "tasks_updated": 0, "projects_created": 1, "sections_created": 0 })
            }
            ImportOp::Undo { .. } => {
                let mut removed = 0;
                for table in [SyncTable::Tasks, SyncTable::Buckets] {
                    for r in tables
                        .entry(table)
                        .or_default()
                        .iter_mut()
                        .filter(|r| r["import_id"] == "run-1" && r["deleted_at"].is_null())
                    {
                        r["deleted_at"] = json!(stamp);
                        r["updated_at"] = json!(stamp);
                        removed += usize::from(table == SyncTable::Tasks);
                    }
                }
                json!({ "tasks_removed": removed, "tasks_kept": 0, "sections_removed": 0, "projects_removed": 1 })
            }
            ImportOp::SectionCreate { .. } | ImportOp::StatusCreate { .. } => json!([]),
            ImportOp::Comment { .. } => json!({}),
        })
    }

    /// NT-48: an apply answers `template_answer`; nothing is answered while offline.
    async fn apply_task_template(
        &self,
        _ws: &str,
        template_id: &str,
        _input: &moduo_tasks_store::templates::ApplyTaskTemplate,
    ) -> Result<moduo_tasks_store::templates::TemplateApplied, ServerError> {
        self.template_op(format!("apply task {template_id}"))
    }

    async fn apply_project_template(
        &self,
        _ws: &str,
        template_id: &str,
        _input: &moduo_tasks_store::templates::ProjectCopy,
    ) -> Result<moduo_tasks_store::templates::TemplateApplied, ServerError> {
        self.template_op(format!("apply project {template_id}"))
    }

    async fn duplicate_project(
        &self,
        _ws: &str,
        project_id: &str,
        _input: &moduo_tasks_store::templates::ProjectCopy,
    ) -> Result<moduo_tasks_store::templates::TemplateApplied, ServerError> {
        self.template_op(format!("duplicate {project_id}"))
    }

    async fn update_template(
        &self,
        _ws: &str,
        kind: moduo_contracts::vocab::TemplateKind,
        template_id: &str,
        patch: &moduo_tasks_store::templates::TemplatePatch,
    ) -> Result<moduo_tasks_store::templates::TemplateWithBody, ServerError> {
        if self.0.offline.get() {
            return Err(ServerError::Network);
        }
        let p = Value::Object(patch.to_op());
        self.0.template_patches.borrow_mut().push(p.clone());
        self.0
            .log
            .borrow_mut()
            .push(format!("template {template_id} {p}"));
        let row = json!({"id": template_id, "workspace_id": WS, "owner_id": ME, "name": "Brief",
            "shared": p.get("shared").cloned().unwrap_or(json!(false)), "body": {}});
        let template =
            moduo_tasks_store::templates::template_from_row(&row, Some(kind)).expect("a template");
        let body = moduo_tasks_store::templates::TemplateBody::of(&json!({}), kind);
        Ok(moduo_tasks_store::templates::TemplateWithBody { template, body })
    }

    async fn can_copy(
        &self,
        _kind: moduo_contracts::vocab::TemplateKind,
        _id: &str,
    ) -> Result<bool, ServerError> {
        Ok(self.0.can_copy.get())
    }

    async fn update_project(
        &self,
        _ws: &str,
        project_id: &str,
        patch: &serde_json::Map<String, Value>,
    ) -> Result<Value, ServerError> {
        ticks_inner().await;
        self.0.log.borrow_mut().push(format!(
            "project {project_id} {}",
            Value::Object(patch.clone())
        ));
        let mut tables = self.0.tables.borrow_mut();
        let buckets = tables.entry(SyncTable::Buckets).or_default();
        let row = buckets
            .iter_mut()
            .find(|b| s(b, "id") == project_id)
            .ok_or_else(|| ServerError::Refused("Project not found.".into()))?;
        if let Some(a) = patch.get("archived_at") {
            let at = if a.is_null() {
                Value::Null
            } else {
                json!("2026-10-20T10:00:00.000Z")
            };
            row["archived_at"] = at;
        }
        for (k, v) in patch.iter().filter(|(k, _)| k.as_str() != "archived_at") {
            row[k] = v.clone();
        }
        Ok(row.clone())
    }

    async fn update_task(
        &self,
        _ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Value, ServerError> {
        self.0.update_calls.set(self.0.update_calls.get() + 1);
        if let Some(Some(parent)) = &patch.parent_id {
            self.known(parent, "parent")?;
        }
        self.known(task_id, "update")?;
        ticks_inner().await;
        let cols = Self::columns(patch);
        self.0
            .log
            .borrow_mut()
            .push(format!("update {}", Value::Object(cols.clone())));
        Ok(self.write(task_id, cols))
    }

    async fn op_update_task(
        &self,
        _ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Vec<Value>, ServerError> {
        self.0.op_update_calls.set(self.0.op_update_calls.get() + 1);
        self.known(task_id, "update")?;
        ticks_inner().await;
        let cols = Self::columns(patch);
        self.0
            .log
            .borrow_mut()
            .push(format!("opUpdate {}", Value::Object(cols.clone())));
        let mut saved = vec![self.write(task_id, cols)];
        if let Some(b) = &patch.bucket_id {
            let kids: Vec<String> = self
                .tasks()
                .iter()
                .filter(|t| s(t, "parent_id") == task_id)
                .map(|t| s(t, "id").to_string())
                .collect();
            for kid in kids {
                let mut m = Map::new();
                m.insert("bucket_id".into(), json!(b));
                saved.push(self.write(&kid, m));
            }
        }
        Ok(saved)
    }

    async fn delete_task(&self, _ws: &str, task_id: &str) -> Result<Value, ServerError> {
        self.known(task_id, "delete")?;
        ticks_inner().await;
        let mut m = Map::new();
        m.insert(
            "deleted_at".into(),
            json!("2026-10-20T10:00:00.000000+00:00"),
        );
        let saved = self.write(task_id, m);
        // Its live subtasks move to the top level in the same op.
        let kids: Vec<String> = self
            .tasks()
            .iter()
            .filter(|t| s(t, "parent_id") == task_id)
            .map(|t| s(t, "id").to_string())
            .collect();
        for kid in kids {
            let mut m = Map::new();
            m.insert("parent_id".into(), Value::Null);
            self.write(&kid, m);
        }
        Ok(saved)
    }

    async fn assign(
        &self,
        _ws: &str,
        task_id: &str,
        assignee: Option<&str>,
    ) -> Result<Value, ServerError> {
        self.known(task_id, "assign")?;
        let mut m = Map::new();
        m.insert("assignee_id".into(), json!(assignee));
        Ok(self.write(task_id, m))
    }

    async fn reschedule(&self, _ws: &str, task_id: &str, at: &str) -> Result<Value, ServerError> {
        self.known(task_id, "reschedule")?;
        let mut m = Map::new();
        m.insert("scheduled_at".into(), json!(at));
        Ok(self.write(task_id, m))
    }

    async fn unschedule(&self, _ws: &str, task_id: &str) -> Result<Value, ServerError> {
        self.known(task_id, "unschedule")?;
        let mut m = Map::new();
        m.insert("scheduled_at".into(), Value::Null);
        Ok(self.write(task_id, m))
    }

    async fn create_relation(
        &self,
        _ws: &str,
        blocker: &str,
        blocked: &str,
    ) -> Result<Value, ServerError> {
        self.known(blocker, "blocker")?;
        self.known(blocked, "blocked")?;
        let row = json!({
            "id": format!("rel-{blocker}-{blocked}"), "workspace_id": WS,
            "blocker_task_id": blocker, "blocked_task_id": blocked,
            "created_at": OLD, "updated_at": self.stamp(),
        });
        self.0
            .tables
            .borrow_mut()
            .entry(SyncTable::Relations)
            .or_default()
            .push(row.clone());
        Ok(row)
    }

    async fn delete_relation(&self, _ws: &str, relation_id: &str) -> Result<(), ServerError> {
        if let Some(rows) = self.0.tables.borrow_mut().get_mut(&SyncTable::Relations) {
            rows.retain(|r| s(r, "id") != relation_id);
        }
        Ok(())
    }
}

/// Every toast and Undo the commands raised.
#[derive(Default)]
pub struct Recorder {
    pub toasts: RefCell<Vec<Toast>>,
    pub undos: RefCell<Vec<(String, Option<Undo>)>>,
}

impl Notifier for Recorder {
    fn toast(&self, toast: Toast) {
        self.toasts.borrow_mut().push(toast);
    }

    fn undo_toast(&self, label: &str, undo: Undo) {
        self.undos
            .borrow_mut()
            .push((label.to_string(), Some(undo)));
    }
}

impl Recorder {
    pub fn clear(&self) {
        self.toasts.borrow_mut().clear();
        self.undos.borrow_mut().clear();
    }

    pub fn said_still_saving(&self) -> bool {
        let toasts = self.toasts.borrow().iter().any(|t| {
            format!("{} {}", t.title, t.description.clone().unwrap_or_default())
                .to_lowercase()
                .contains("still saving")
        });
        toasts
            || self
                .undos
                .borrow()
                .iter()
                .any(|(l, _)| l.to_lowercase().contains("still saving"))
    }

    pub fn said_offline(&self) -> bool {
        self.toasts.borrow().iter().any(|t| t.title == "Offline")
    }

    pub fn errors(&self) -> Vec<String> {
        self.toasts
            .borrow()
            .iter()
            .filter(|t| t.error)
            .map(|t| t.title.clone())
            .collect()
    }

    pub fn undo_labels(&self) -> Vec<String> {
        self.undos.borrow().iter().map(|(l, _)| l.clone()).collect()
    }

    /// The `i`th Undo, taken (it runs once).
    pub fn take_undo(&self, i: usize) -> Undo {
        self.undos.borrow_mut()[i]
            .1
            .take()
            .expect("an Undo not yet taken")
    }
}

pub type TestStore = Store<Fake>;
pub type Commands = TaskCommands<Fake, Fake>;

pub struct Mounted {
    pub fake: Fake,
    pub store: Rc<TestStore>,
    pub cmds: Commands,
    pub said: Rc<Recorder>,
    _hold: Hold,
}

pub fn timing() -> Timing {
    Timing {
        persist_ms: 0,
        throttle_ms: 0,
        retry_ms: 60_000,
        ..Timing::default()
    }
}

/// A store on `fake`, loaded, and the commands on it (`renderTasksHook` with edit access).
pub async fn mount(fake: &Fake) -> Mounted {
    let store = Store::shared(
        fake.clone(),
        ME,
        WS,
        StoreOptions {
            copies: None,
            timing: timing(),
            tz: TimeZone::UTC,
            clock: None,
        },
    );
    let hold = store.acquire();
    store.run().await;
    let said = Rc::new(Recorder::default());
    let cmds = TaskCommands::new(CommandContext {
        store: store.clone(),
        server: Rc::new(fake.clone()),
        user_id: ME.into(),
        workspace_id: WS.into(),
        can_edit: true,
        notifier: said.clone(),
        tz: TimeZone::UTC,
    });
    Mounted {
        fake: fake.clone(),
        store,
        cmds,
        said,
        _hold: hold,
    }
}

/// Let what was spawned run.
pub async fn ticks() {
    for _ in 0..40 {
        tokio::task::yield_now().await;
    }
}

/// Spawn the store's flush (the outbox drain).
pub fn spawn_flush(store: &Rc<TestStore>) -> tokio::task::JoinHandle<()> {
    let store = store.clone();
    tokio::task::spawn_local(async move { store.flush().await })
}

/// A capture of `id` waits in the outbox; the flush is sending it now (held).
pub async fn flushing_capture(m: &Mounted, row: Value) -> tokio::task::JoinHandle<()> {
    let id = s(&row, "id").to_string();
    m.store
        .enqueue(OutboxEntry::create(&format!("op-{id}"), row));
    let flush = spawn_flush(&m.store);
    ticks().await;
    assert!(m.store.has_outbox_entries(&id));
    flush
}

/// A shown task's field (overlays on top).
pub fn shown(m: &Mounted, id: &str) -> Option<moduo_contracts::model::Task> {
    m.store
        .snapshot()
        .tasks
        .iter()
        .find(|t| t.id == id)
        .cloned()
}
