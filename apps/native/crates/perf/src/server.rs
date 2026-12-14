//! An in-memory server for the store and the commands: answers every read from the fixture's
//! rows at once (no network, no sleeps), so what's timed is the app's own work.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::task_rows::{task_patch_to_columns, TaskFieldPatch};
use moduo_sync_kernel::collection::CollectionRead;
use moduo_tasks_commands::{CommandServer, Notifier, Toast, Undo};
use moduo_tasks_store::reads::{AccessResult, IdsResult, Part, ReadInput, SearchResult, SyncTable};
use moduo_tasks_store::store::{ServerError, TasksServer};
use serde_json::{Map, Value};

use crate::fixture::{stamp, Fixture};

#[derive(Default)]
pub struct Inner {
    tables: RefCell<HashMap<SyncTable, Vec<Value>>>,
    /// Task id to its index in the Tasks rows.
    task_at: RefCell<HashMap<String, usize>>,
    clock: Cell<u64>,
}

#[derive(Clone, Default)]
pub struct PerfServer(pub Rc<Inner>);

fn s<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn newest<'a>(rows: impl Iterator<Item = &'a Value>) -> Option<String> {
    rows.map(|r| s(r, "updated_at"))
        .filter(|s| !s.is_empty())
        .max()
        .map(str::to_string)
}

impl PerfServer {
    pub fn new(fixture: &Fixture) -> Self {
        let inner = Inner::default();
        let task_at = fixture
            .rows(SyncTable::Tasks)
            .iter()
            .enumerate()
            .map(|(i, r)| (s(r, "id").to_string(), i))
            .collect();
        *inner.tables.borrow_mut() = fixture.tables.clone();
        *inner.task_at.borrow_mut() = task_at;
        Self(Rc::new(inner))
    }

    /// A stamp later than every one handed out before.
    pub fn next_stamp(&self) -> String {
        let k = self.0.clock.get() + 1;
        self.0.clock.set(k);
        stamp(k)
    }

    /// Lays `cols` on a task's row with a new stamp; the row after.
    pub fn write_task(&self, id: &str, cols: Map<String, Value>) -> Result<Value, ServerError> {
        let at = self.0.task_at.borrow().get(id).copied();
        let Some(i) = at else {
            return Err(ServerError::Refused("No such task.".into()));
        };
        let stamp = self.next_stamp();
        let mut tables = self.0.tables.borrow_mut();
        let row = &mut tables.get_mut(&SyncTable::Tasks).expect("tasks")[i];
        if let Some(obj) = row.as_object_mut() {
            obj.extend(cols);
            obj.insert("updated_at".into(), Value::String(stamp));
        }
        Ok(row.clone())
    }

    fn columns(patch: &TaskFieldPatch) -> Map<String, Value> {
        let mut cols = task_patch_to_columns(patch, "");
        cols.remove("updated_at");
        cols
    }
}

impl TasksServer for PerfServer {
    async fn read(&self, input: ReadInput) -> Result<CollectionRead<Value>, ServerError> {
        let tables = self.0.tables.borrow();
        let all = tables.get(&input.table).map_or(&[][..], Vec::as_slice);
        let live = |r: &&Value| s(r, "deleted_at").is_empty();
        let rows: Vec<Value> = if let Some(ids) = &input.ids {
            all.iter()
                .filter(live)
                .filter(|r| ids.iter().any(|i| i == s(r, "id")))
                .cloned()
                .collect()
        } else if let Some(since) = &input.since {
            all.iter()
                .filter(|r| s(r, "updated_at") >= since.as_str())
                .cloned()
                .collect()
        } else {
            match (input.table, input.part) {
                (SyncTable::Tasks, Some(part)) => all
                    .iter()
                    .filter(live)
                    .filter(|r| {
                        let open = matches!(s(r, "status_category"), "todo" | "in_progress");
                        open == (part == Part::Open)
                    })
                    .cloned()
                    .collect(),
                _ => all.iter().filter(live).cloned().collect(),
            }
        };
        Ok(CollectionRead {
            max_updated_at: newest(rows.iter()),
            rows,
            deleted: vec![],
            truncated: None,
            whole: false,
        })
    }

    async fn ids(&self, _ws: &str, table: SyncTable) -> Result<IdsResult, ServerError> {
        let tables = self.0.tables.borrow();
        let ids = tables
            .get(&table)
            .map(|rows| rows.iter().map(|r| s(r, "id").to_string()).collect())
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
}

const NOT_HERE: &str = "The perf server takes only task edits.";

impl CommandServer for PerfServer {
    async fn update_task(
        &self,
        _ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Value, ServerError> {
        self.write_task(task_id, Self::columns(patch))
    }

    async fn op_update_task(
        &self,
        _ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Vec<Value>, ServerError> {
        Ok(vec![self.write_task(task_id, Self::columns(patch))?])
    }

    async fn delete_task(&self, _ws: &str, _id: &str) -> Result<Value, ServerError> {
        Err(ServerError::Refused(NOT_HERE.into()))
    }

    async fn assign(&self, _ws: &str, _id: &str, _a: Option<&str>) -> Result<Value, ServerError> {
        Err(ServerError::Refused(NOT_HERE.into()))
    }

    async fn reschedule(&self, _ws: &str, _id: &str, _at: &str) -> Result<Value, ServerError> {
        Err(ServerError::Refused(NOT_HERE.into()))
    }

    async fn unschedule(&self, _ws: &str, _id: &str) -> Result<Value, ServerError> {
        Err(ServerError::Refused(NOT_HERE.into()))
    }

    async fn create_relation(&self, _ws: &str, _a: &str, _b: &str) -> Result<Value, ServerError> {
        Err(ServerError::Refused(NOT_HERE.into()))
    }

    async fn delete_relation(&self, _ws: &str, _id: &str) -> Result<(), ServerError> {
        Err(ServerError::Refused(NOT_HERE.into()))
    }
}

/// Toasts go nowhere; a command that raised an error toast is counted (a scenario checks none).
#[derive(Default)]
pub struct Quiet {
    pub errors: Cell<usize>,
}

impl Notifier for Quiet {
    fn toast(&self, toast: Toast) {
        if toast.error {
            self.errors.set(self.errors.get() + 1);
        }
    }

    fn undo_toast(&self, _label: &str, _undo: Undo) {}
}
