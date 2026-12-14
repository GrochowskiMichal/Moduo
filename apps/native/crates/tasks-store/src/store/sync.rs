//! Reading the server (\`store.ts\` \`syncOnce\` :846-897, \`readFirst\` :998-1066, \`readChanges\`
//! :1069-1092): a first load in two phases, or a delta per table.
//!
//! The traps this file exists for:
//!   - **The first screen paints first** (docs/decisions/data.md, TS-R1): open tasks (and every
//!     small table) land and mark the store loaded before Done, Won't do and Backlog arrive.
//!     Until the rest is in, the open read lands row by row: "not in the list" isn't "gone".
//!   - **A full read every 24 h** (\`full_read_ms\`): a delta never re-reads a row the server
//!     changed without a new stamp.
//!   - **A lost network is Offline at once; a refusal keeps the copy** and says it isn't up to
//!     date (\`sync_error\`): never yesterday's copy passed off as live.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use futures::future::{join, join_all};
use moduo_sync_kernel::collection::CollectionRead;
use moduo_sync_kernel::delta::{read_delta, DeltaPage, DeltaSpec};
use moduo_sync_kernel::landing::LandingRule;
use moduo_sync_kernel::stamps::{newest_of, MissingStamp};
use serde_json::Value;

use super::{Row, ServerError, Store, TasksServer, SYNC_TABLES};
use crate::reads::{Part, ReadInput, SyncTable};

/// A delta past its ceiling reads on from where it stopped, at most this many times.
pub(super) const DELTA_ROUNDS: u32 = 20;

const OFFLINE_FIRST: &str = "You're offline. Your tasks show once you're back online.";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Kind {
    /// The first hold.
    Open,
    /// A later read (a cue, a Retry).
    Quiet,
}

/// One delta page; its rows are taken out when they land (never copied).
struct Page {
    rows: RefCell<Vec<Value>>,
    deleted: Vec<String>,
    max_updated_at: Option<String>,
    truncated: Option<moduo_sync_kernel::collection::Truncation>,
    whole: bool,
}

impl From<CollectionRead<Value>> for Page {
    fn from(r: CollectionRead<Value>) -> Self {
        Self {
            rows: RefCell::new(r.rows),
            deleted: r.deleted,
            max_updated_at: r.max_updated_at,
            truncated: r.truncated,
            whole: r.whole,
        }
    }
}

impl<S: TasksServer> Store<S> {
    /// Read what changed now (after an op whose answer isn't the row it moved, a reconnect).
    pub async fn sync_now(&self) {
        self.sync(Kind::Quiet).await;
    }

    /// One read at a time: one asked for while another runs follows it, once.
    pub(super) async fn sync(&self, kind: Kind) {
        let wait_for = {
            let mut i = self.inner.borrow_mut();
            if i.disposed {
                return;
            }
            if i.syncing {
                i.again = true;
                // Resolve once the follow-up read (the next one to start) is done.
                Some(self.sync_started.get() + 1)
            } else {
                i.syncing = true;
                None
            }
        };
        if let Some(target) = wait_for {
            let mut rx = self.sync_done.subscribe();
            let _ = rx.wait_for(|done| *done >= target).await;
            return;
        }
        let mut kind = kind;
        loop {
            self.sync_started.set(self.sync_started.get() + 1);
            self.sync_once(kind).await;
            let mut i = self.inner.borrow_mut();
            if i.again && !i.disposed {
                i.again = false;
                kind = Kind::Quiet;
                self.sync_done.send_replace(self.sync_started.get());
                continue;
            }
            i.syncing = false;
            let done = if i.disposed {
                u64::MAX
            } else {
                self.sync_started.get()
            };
            drop(i);
            self.sync_done.send_replace(done);
            break;
        }
    }

    async fn sync_once(&self, _kind: Kind) {
        // The device copy goes in first: a read that lands before it would be overwritten by an
        // older copy's flags.
        self.hydrate().await;
        let started = self.now();
        let (delta, feed_first) = {
            let i = self.inner.borrow();
            if i.disposed {
                return;
            }
            let has_cursor = i
                .tables
                .get(&SyncTable::Tasks)
                .is_some_and(|t| t.cursor.is_some());
            let delta =
                has_cursor && i.rest_loaded && started - i.full_read_at < self.timing.full_read_ms;
            (delta, i.access_cursor.is_none())
        };
        // The grant feed's starting point is taken before the tables are read, so a change made
        // while they load is still seen by the next read.
        let tables = async {
            if delta {
                self.read_changes(started).await
            } else {
                self.read_first(started).await
            }
        };
        // Together (`store.ts`): the feed's read is sent first, so its start predates the tables'.
        // A first load lands in bulk: its snapshots go out at most every `bulk_publish_ms`.
        self.bulk.set(!delta);
        let read = if feed_first {
            join(self.read_access_feed(), tables).await.1
        } else {
            tables.await
        };
        self.bulk.set(false);
        if let Err(e) = read {
            self.on_read_failed(e);
            return;
        }
        if !feed_first {
            self.read_access_feed().await;
        }
        {
            let now = self.now();
            let mut i = self.inner.borrow_mut();
            if i.disposed {
                return;
            }
            i.reached_server = true;
            i.from_cache = false;
            i.error = None;
            i.sync_error = None;
            i.offline = false;
            i.loaded = true;
            // A first load (a whole read) checked everything; after deltas, check now and then
            // what's still yours, and at once when the projects you see changed.
            let projects_changed = std::mem::take(&mut i.projects_changed);
            if !delta {
                i.access_checked_at = started;
            } else if projects_changed || now - i.access_checked_at >= self.timing.access_check_ms {
                i.access_check_due = true;
            }
        }
        self.changed();
        self.mark_dirty();
    }

    fn on_read_failed(&self, e: ServerError) {
        {
            let mut i = self.inner.borrow_mut();
            match e {
                ServerError::Network => {
                    i.offline = true;
                    if !i.loaded {
                        // Offline with nothing on the device: say so rather than "no tasks".
                        i.error = Some(OFFLINE_FIRST.into());
                        i.loaded = true;
                    }
                }
                ServerError::Refused(message) => {
                    if !i.loaded {
                        i.error = Some(message);
                        i.loaded = true;
                    } else {
                        i.sync_error = Some(message);
                    }
                }
            }
        }
        self.changed();
        self.mark_dirty();
    }

    fn input(&self, table: SyncTable) -> ReadInput {
        ReadInput::new(&self.workspace_id, table)
    }

    /// Land a whole read of a table (what it lacks goes, unless it arrived after the read began).
    fn land_whole(
        &self,
        table: SyncTable,
        read: CollectionRead<Value>,
        started: i64,
        cursor: bool,
    ) {
        let mut i = self.inner.borrow_mut();
        let Some(t) = i.tables.get_mut(&table) else {
            return;
        };
        let rows = read.rows.into_iter().map(Row).collect();
        t.land_whole(rows, &[] as &[String], started, read.truncated);
        if cursor {
            if let Some(max) = read.max_updated_at {
                t.cursor = Some(max);
            }
        }
    }

    /// A first load: open tasks (and everything small) first, then the rest.
    async fn read_first(&self, started: i64) -> Result<(), ServerError> {
        let phase1: Vec<&super::TableSpec> = SYNC_TABLES.iter().filter(|t| t.phase == 1).collect();
        let reads = join_all(phase1.iter().map(|t| {
            let input = self.input(t.table);
            let input = if t.table == SyncTable::Tasks {
                input.part(Part::Open)
            } else {
                input
            };
            self.server.read(input)
        }))
        .await;
        let mut open_ids = Vec::new();
        let mut open_stamp = None;
        let mut answers = Vec::new();
        for (t, read) in phase1.iter().zip(reads) {
            answers.push((t, read?));
        }
        for (t, read) in answers {
            if t.table == SyncTable::Tasks {
                // The rest isn't read yet: keep the copy's other rows until it is.
                let mut i = self.inner.borrow_mut();
                if let Some(tasks) = i.tables.get_mut(&SyncTable::Tasks) {
                    open_ids = read
                        .rows
                        .iter()
                        .map(|r| r["id"].as_str().unwrap_or("").to_string())
                        .collect();
                    tasks.truncated = read.truncated.clone();
                    tasks.land(
                        read.rows.into_iter().map(Row),
                        LandingRule::Answer,
                        Some(started),
                    );
                }
                open_stamp = read.max_updated_at;
                continue;
            }
            self.land_whole(t.table, read, started, t.delta);
        }
        // Open tasks are on screen now.
        self.inner.borrow_mut().loaded = true;
        self.changed();

        let phase2: Vec<&super::TableSpec> = SYNC_TABLES.iter().filter(|t| t.phase == 2).collect();
        let (rest, later) = join(
            self.server
                .read(self.input(SyncTable::Tasks).part(Part::Rest)),
            join_all(phase2.iter().map(|t| self.server.read(self.input(t.table)))),
        )
        .await;
        let mut rest = rest?;
        // A counts or history table that fails (not the network) is read again by the next delta
        // and never holds the store in first-load mode.
        let mut landed = Vec::new();
        for (t, read) in phase2.iter().zip(later) {
            match read {
                Ok(read) => landed.push((t.table, read)),
                Err(ServerError::Network) => return Err(ServerError::Network),
                Err(ServerError::Refused(_)) => {}
            }
        }
        {
            let mut i = self.inner.borrow_mut();
            if let Some(tasks) = i.tables.get_mut(&SyncTable::Tasks) {
                // The whole is the open tasks (held already: not copied) and the rest; a row in
                // both lands from the rest, once (the last of a repeated id wins).
                let mut at: HashMap<String, usize> = HashMap::new();
                let mut all: Vec<Row> = Vec::with_capacity(rest.rows.len());
                for row in std::mem::take(&mut rest.rows) {
                    let id = row["id"].as_str().unwrap_or("").to_string();
                    match at.get(&id) {
                        Some(&n) => all[n] = Row(row),
                        None => {
                            at.insert(id, all.len());
                            all.push(Row(row));
                        }
                    }
                }
                let truncated = tasks.truncated.clone().or(rest.truncated.clone());
                tasks.land_whole(all, &open_ids, started, truncated);
                // "": read, but empty: later reads take its live rows until it has a stamp.
                tasks.cursor = Some(
                    newest_of(open_stamp.as_deref(), rest.max_updated_at.as_deref())
                        .unwrap_or("")
                        .to_string(),
                );
            }
        }
        for (table, read) in landed {
            self.land_whole(table, read, started, true);
        }
        {
            let mut i = self.inner.borrow_mut();
            i.rest_loaded = true;
            i.full_read_at = started;
        }
        // A whole read is when the device copy is written whole again: rows it never held, or
        // an older version a racing write left, don't outlive a day (validator, PR #1175).
        self.mark_unwritten();
        Ok(())
    }

    /// A later read: only what changed since each cursor (whole for the stampless tables).
    async fn read_changes(&self, started: i64) -> Result<(), ServerError> {
        let reads = join_all(SYNC_TABLES.iter().map(|t| async move {
            if t.delta {
                return self.read_table_changes(t.table, started).await;
            }
            let read = self.server.read(self.input(t.table)).await?;
            let before: Option<HashSet<String>> = (t.table == SyncTable::Buckets).then(|| {
                let i = self.inner.borrow();
                i.tables
                    .get(&SyncTable::Buckets)
                    .map(|b| b.rows().keys().cloned().collect())
                    .unwrap_or_default()
            });
            self.land_whole(t.table, read, started, false);
            if let Some(before) = before {
                let mut i = self.inner.borrow_mut();
                let after: HashSet<String> = i
                    .tables
                    .get(&SyncTable::Buckets)
                    .map(|b| b.rows().keys().cloned().collect())
                    .unwrap_or_default();
                if after != before {
                    i.projects_changed = true;
                }
            }
            Ok(())
        }))
        .await;
        reads.into_iter().collect()
    }

    /// One table's changes since its cursor, from the lookback, page after page. A table never
    /// read reads its live rows. A failed page stops it; the cursor keeps what came before.
    async fn read_table_changes(&self, table: SyncTable, started: i64) -> Result<(), ServerError> {
        let cursor = {
            let mut i = self.inner.borrow_mut();
            let Some(t) = i.tables.get_mut(&table) else {
                return Ok(());
            };
            t.landed.prune();
            t.cursor.clone().filter(|c| !c.is_empty())
        };
        let Some(cursor) = cursor else {
            let read = self.server.read(self.input(table)).await?;
            self.land_whole(table, read, started, true);
            return Ok(());
        };
        let error: RefCell<Option<ServerError>> = RefCell::new(None);
        let spec = DeltaSpec {
            cursor,
            lag_ms: self.timing.lag_ms,
            max_pages: DELTA_ROUNDS,
            missing: MissingStamp::Newer,
        };
        read_delta(
            spec,
            |since, prev: Option<DeltaPage<Page>>| {
                // A delta past its ceiling reads on from where it stopped.
                let from = match prev {
                    Some(prev) => prev.page.max_updated_at,
                    None => Some(since),
                };
                let mut input = self.input(table);
                input.since = from;
                let answer = self.server.read(input);
                let error = &error;
                async move {
                    match answer.await {
                        Ok(res) => Some(DeltaPage {
                            newest: res.max_updated_at.clone(),
                            more: !res.whole
                                && res.truncated.is_some()
                                && res.max_updated_at.is_some(),
                            page: Page::from(res),
                        }),
                        Err(e) => {
                            *error.borrow_mut() = Some(e);
                            None
                        }
                    }
                }
            },
            |res: &Page| {
                let mut i = self.inner.borrow_mut();
                let Some(t) = i.tables.get_mut(&table) else {
                    return;
                };
                let rows = std::mem::take(&mut *res.rows.borrow_mut());
                if res.whole {
                    let rows = rows.into_iter().map(Row).collect();
                    t.land_whole(rows, &[] as &[String], started, res.truncated.clone());
                    return;
                }
                t.land(
                    rows.into_iter().map(Row),
                    LandingRule::Answer,
                    Some(started),
                );
                t.forget(&res.deleted, Some(started));
            },
            |cursor| {
                if let Some(t) = self.inner.borrow_mut().tables.get_mut(&table) {
                    t.cursor = Some(cursor.to_string());
                }
            },
        )
        .await;
        match error.into_inner() {
            Some(e) => Err(e),
            None => Ok(()),
        }
    }
}
