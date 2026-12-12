//! Who sees what (\`store.ts\` \`checkAccess\` :1101-1171, the grant feed :1180-1280, search
//! :1288-1330).
//!
//! The traps this file exists for:
//!   - **RLS hides, it never deletes.** A row you lose access to never appears in a delta: only
//!     comparing a table's live ids with the copy drops it, and a task takes its own rows with
//!     it. Rows shared with you since bump no stamp: they are read by id. An id list cut at its
//!     ceiling drops nothing (absent may only mean not reached).
//!   - **No private row stays on the device a moment longer**: a drop writes the copy at once.
//!   - **The feed is handled once per change**: a read re-reads its lookback, so each change is
//!     remembered while a read can still bring it back; what came before the session is the
//!     session's first check's.
//!   - **The copy answers search alone only when it holds everything** (the closed tasks are in
//!     and no read was cut); else the server searches and the matches the copy lacks are read in.

use std::collections::HashSet;

use moduo_contracts::vocab::AccessChangeResource;
use moduo_sync_kernel::landing::LandingRule;
use moduo_sync_kernel::stamps::{is_newer, newest_of, stamp_minus};

use super::{Row, Store, TasksServer, SYNC_TABLES, TASK_ROWS};
use crate::reads::{AccessChange, ReadInput, SyncTable};

/// The grant feed's start when it was empty at the session's first read.
const EPOCH: &str = "1970-01-01T00:00:00+00:00";
/// How many ids one server search answers with.
pub const SEARCH_LIMIT: usize = 200;

impl<S: TasksServer> Store<S> {
    /// Drop rows whose access was taken away, and read by id the ones shared with you since.
    /// Runs after a session's first delta, at most every \`access_check_ms\`, at once when the
    /// projects you see changed, and when the grant feed asks.
    pub async fn check_access(&self) {
        {
            let mut i = self.inner.borrow_mut();
            if i.disposed {
                return;
            }
            if i.access_checking {
                // A change arrived while a check ran (which may have read past it).
                i.access_check_due = true;
                return;
            }
            i.access_checking = true;
        }
        let started = self.now();
        let mut touched = false;
        let mut failed = false;
        for t in SYNC_TABLES.iter().filter(|t| t.delta) {
            let Ok(res) = self.server.ids(&self.workspace_id, t.table).await else {
                failed = true;
                break;
            };
            let (gone, added) = {
                let i = self.inner.borrow();
                let Some(table) = i.tables.get(&t.table) else {
                    break;
                };
                if !res.complete {
                    continue;
                }
                let keep: HashSet<&str> = res.ids.iter().map(String::as_str).collect();
                let landed = &table.landed;
                let gone: Vec<String> = landed
                    .rows
                    .keys()
                    .filter(|id| !keep.contains(id.as_str()))
                    .filter(|id| landed.seen_at.get(*id).copied().unwrap_or(0) < started)
                    .cloned()
                    .collect();
                let added: Vec<String> = res
                    .ids
                    .iter()
                    .filter(|id| {
                        !landed.rows.contains_key(*id) && !landed.gone_at.contains_key(*id)
                    })
                    .cloned()
                    .collect();
                (gone, added)
            };
            if !added.is_empty() {
                let input = ReadInput::new(&self.workspace_id, t.table).ids(added);
                let Ok(got) = self.server.read(input).await else {
                    failed = true;
                    break;
                };
                if !got.rows.is_empty() {
                    if let Some(table) = self.inner.borrow_mut().tables.get_mut(&t.table) {
                        table.land(
                            got.rows.into_iter().map(Row),
                            LandingRule::Answer,
                            Some(started),
                        );
                    }
                    touched = true;
                }
            }
            if !gone.is_empty() {
                touched = true;
                self.drop_rows(t.table, &gone);
            }
        }
        if !failed {
            self.inner.borrow_mut().access_checked_at = started;
        }
        if touched {
            self.changed();
            // Leave no private row on the device a moment longer than needed.
            self.persist_now();
        }
        self.inner.borrow_mut().access_checking = false;
    }

    /// Forget rows you can no longer see; a task takes its own rows with it.
    fn drop_rows(&self, table: SyncTable, ids: &[String]) {
        let mut i = self.inner.borrow_mut();
        if let Some(t) = i.tables.get_mut(&table) {
            t.forget(ids, None);
        }
        if table != SyncTable::Tasks {
            return;
        }
        let gone: HashSet<&str> = ids.iter().map(String::as_str).collect();
        for (dependent, column) in TASK_ROWS {
            let Some(t) = i.tables.get_mut(&dependent) else {
                continue;
            };
            let of_gone: Vec<String> = t
                .rows()
                .iter()
                .filter(|(_, r)| {
                    r.0.get(column)
                        .and_then(|v| v.as_str())
                        .is_some_and(|task| gone.contains(task))
                })
                .map(|(id, _)| id.clone())
                .collect();
            if !of_gone.is_empty() {
                t.forget(&of_gone, None);
            }
        }
    }

    // ── The grant feed (TV-D11b) ──────────────────────────────────────────────

    /// Read what changed in who sees what since the feed's cursor. The first read of a session
    /// only takes the cursor: the session's first access check covers everything before it.
    pub(super) async fn read_access_feed(&self) {
        let (first, since) = {
            let i = self.inner.borrow();
            if i.disposed {
                return;
            }
            match &i.access_cursor {
                None => (true, None),
                Some(c) if c.is_empty() => (false, Some(EPOCH.to_string())),
                Some(c) => (false, Some(stamp_minus(c, self.timing.lag_ms))),
            }
        };
        // A failure is read again with the next delta (the tables' reads report a lost network).
        let Ok(res) = self.server.access_changes(&self.workspace_id, since).await else {
            return;
        };
        let changes = {
            let mut i = self.inner.borrow_mut();
            if !res.supported || i.disposed {
                return;
            }
            if first {
                i.access_start = res.max_changed_at.clone();
            }
            let held = i.access_cursor.clone().filter(|c| !c.is_empty());
            i.access_cursor = Some(
                newest_of(held.as_deref(), res.max_changed_at.as_deref())
                    .unwrap_or("")
                    .to_string(),
            );
            if first {
                return;
            }
            // What the lookback re-reads from before the session began is the first check's.
            match &i.access_start {
                Some(start) => res
                    .changes
                    .into_iter()
                    .filter(|c| is_newer(Some(&c.changed_at), Some(start)))
                    .collect(),
                None => res.changes,
            }
        };
        self.note_access_changes(changes);
    }

    /// A grant feed change that came live (NT-7 feeds it): handled with the others by \`run\`.
    pub fn access_changed(&self, change: AccessChange) {
        self.note_access_changes(vec![change]);
    }

    /// Changes from the feed (a read, or Realtime): handled together, once each.
    fn note_access_changes(&self, changes: Vec<AccessChange>) {
        let mut i = self.inner.borrow_mut();
        if i.disposed {
            return;
        }
        // A change is remembered while a read can still bring it back: while its stamp is inside
        // the lookback before the cursor (a quiet feed keeps its cursor).
        if let Some(cursor) = i.access_cursor.clone().filter(|c| !c.is_empty()) {
            let floor = stamp_minus(&cursor, self.timing.lag_ms);
            i.access_seen
                .retain(|_, stamp| !is_newer(Some(&floor), Some(stamp)));
        }
        for c in changes {
            let key = if c.id.is_empty() {
                format!(
                    "{}:{}:{}",
                    c.resource_type.as_str(),
                    c.resource_id,
                    c.changed_at
                )
            } else {
                c.id.clone()
            };
            if i.access_seen.contains_key(&key) {
                continue;
            }
            i.access_seen.insert(key, c.changed_at.clone());
            if c.resource_type == AccessChangeResource::Task {
                i.access_tasks.insert(c.resource_id);
            } else {
                i.access_full = true;
            }
        }
    }

    /// What the feed asked for: the whole check, or the named tasks by id.
    pub(super) async fn apply_access_queue(&self) {
        let (full, tasks) = {
            let mut i = self.inner.borrow_mut();
            (
                std::mem::take(&mut i.access_full),
                std::mem::take(&mut i.access_tasks),
            )
        };
        if full {
            // The whole check reads every table's ids, the tasks' included.
            self.check_access().await;
        } else if !tasks.is_empty() {
            self.recheck_tasks(tasks.into_iter().collect()).await;
        }
    }

    /// Tasks the feed named (shared with you, unshared, moved): read them by id. One you can see
    /// lands; one you held and can't see any more leaves with its own rows. A task new to you
    /// brings its comments, completions and sessions through the whole check.
    async fn recheck_tasks(&self, ids: Vec<String>) {
        let started = self.now();
        let input = ReadInput::new(&self.workspace_id, SyncTable::Tasks).ids(ids.clone());
        // A failure: the next delta's access check (or the periodic one) catches it.
        let Ok(got) = self.server.read(input).await else {
            return;
        };
        let (fresh, gone, any) = {
            let mut i = self.inner.borrow_mut();
            if i.disposed {
                return;
            }
            let Some(tasks) = i.tables.get_mut(&SyncTable::Tasks) else {
                return;
            };
            let rows: Vec<Row> = got.rows.into_iter().map(Row).collect();
            let present: HashSet<String> = rows
                .iter()
                .map(|r| r.0["id"].as_str().unwrap_or("").to_string())
                .collect();
            let fresh = present.iter().any(|id| !tasks.rows().contains_key(id));
            let any = !rows.is_empty();
            tasks.land(rows, LandingRule::Answer, Some(started));
            let landed = &tasks.landed;
            let gone: Vec<String> = ids
                .iter()
                .filter(|id| !present.contains(*id) && landed.rows.contains_key(*id))
                .filter(|id| landed.seen_at.get(*id).copied().unwrap_or(0) < started)
                .cloned()
                .collect();
            (fresh, gone, any)
        };
        if !gone.is_empty() {
            self.drop_rows(SyncTable::Tasks, &gone);
        }
        if any || !gone.is_empty() {
            self.changed();
            if gone.is_empty() {
                self.mark_dirty();
            } else {
                // Leave no private row on the device a moment longer than needed.
                self.persist_now();
            }
        }
        if fresh {
            self.inner.borrow_mut().access_check_due = true;
        }
    }

    // ── Search (TV-D11b) ──────────────────────────────────────────────────────

    /// Whether the copy holds every task you can see: the closed tasks are in, no read was cut.
    pub fn covers_search(&self) -> bool {
        let i = self.inner.borrow();
        i.rest_loaded
            && i.tables
                .get(&SyncTable::Tasks)
                .is_some_and(|t| t.truncated.is_none())
    }

    /// Search every task on the server when the copy can't answer alone, and read the matches
    /// it lacks into the copy. \`None\` when the copy is enough, or when the server can't search
    /// (offline, an older database): the views search the copy either way.
    pub async fn search_tasks(&self, query: &str) -> Option<Vec<String>> {
        let q = query.trim();
        {
            let i = self.inner.borrow();
            if q.is_empty() || i.offline || i.disposed {
                return None;
            }
        }
        if self.covers_search() {
            return None;
        }
        let res = self
            .server
            .search(&self.workspace_id, q, SEARCH_LIMIT)
            .await
            .ok()?;
        if !res.supported {
            return None;
        }
        let missing: Vec<String> = {
            let i = self.inner.borrow();
            let tasks = i.tables.get(&SyncTable::Tasks)?;
            res.ids
                .iter()
                .filter(|id| !tasks.rows().contains_key(*id))
                .cloned()
                .collect()
        };
        if !missing.is_empty() {
            let started = self.now();
            let input = ReadInput::new(&self.workspace_id, SyncTable::Tasks).ids(missing);
            // A failed read: the ids still narrow what the copy holds.
            if let Ok(got) = self.server.read(input).await {
                if !got.rows.is_empty() {
                    let rows = got.rows.into_iter().map(Row);
                    let landed = match self.inner.borrow_mut().tables.get_mut(&SyncTable::Tasks) {
                        Some(tasks) => {
                            tasks.land(rows, LandingRule::Answer, Some(started));
                            true
                        }
                        None => false,
                    };
                    if landed {
                        self.changed();
                        self.mark_dirty();
                    }
                }
            }
        }
        Some(res.ids)
    }
}
