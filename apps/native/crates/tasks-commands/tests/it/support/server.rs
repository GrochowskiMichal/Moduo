//! The fake's store side (the reads and the capture and status ops the store sends) and its NT-56
//! helpers: split from `mod.rs` to keep each file small.

use super::*;

impl Fake {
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
            for key in [
                "started_at",
                "phase_started_at",
                "control_at",
                "seen_at",
                "ended_at",
            ] {
                if let Ok(at) = s(r, key).parse::<jiff::Timestamp>() {
                    let back = at - jiff::SignedDuration::from_secs(seconds);
                    r[key] = json!(moduo_contracts::task_rows::iso_string(back));
                }
            }
        }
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
