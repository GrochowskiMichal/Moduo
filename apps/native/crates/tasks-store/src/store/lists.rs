//! The snapshot assembled from the pools (step 2 of the native perf plan): each table's list kept
//! while its shown rows didn't change, the tasks as shared rows patched per changed id (step 2b),
//! and the indexes caught up with what this build changed (step 3).
//!
//! The traps:
//!   - **A task is never copied.** The pool holds each converted row as an `Arc<Task>`; the live
//!     and archived tables are pointer lists and persistent by-id maps over those same rows.
//!   - **The indexes apply this build's changes only** (`local`), not the ones still waiting to be
//!     published (`pending`, which a reader gets in `Snapshot::changes`).

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use indexmap::IndexMap;
use jiff::tz::TimeZone;
use moduo_contracts::model::{
    AgentSession, Area, Bucket, ProjectStatus, Section, Tag, TagLink, Task, TaskCompletion,
    TaskQueueEntry, TaskRelation, TaskReminder, TaskSession, TaskWaitingEntry, Team, TeamMember,
};
use moduo_contracts::task_rows as rows;
use moduo_tasks_core::index::{self, TaskIndexes};
use moduo_tasks_core::table::{same_rows, ById, RowId, Table};
use serde_json::Value;

use super::pool::{Convert, Pool};
use super::snapshot::{Changes, Snapshot};
use super::Table as Collection;
use crate::reads::SyncTable;

/// `next` as an `Arc`, or `old` when it holds the same rows.
fn reuse<T: PartialEq>(old: &Arc<Vec<T>>, next: Vec<T>) -> Arc<Vec<T>> {
    if **old == next {
        old.clone()
    } else {
        Arc::new(next)
    }
}

/// `next` as a table, or `old` when it holds the same rows in the same places.
fn reuse_table<T: PartialEq + RowId>(
    old: &Table<T>,
    rows: Vec<Arc<T>>,
    by_id: ById<T>,
) -> Table<T> {
    let same = same_rows(old.rows(), &rows)
        && rows
            .iter()
            .all(|r| old.seq(r.row_id()) == by_id.get(r.row_id()).map(|e| e.seq));
    if same {
        old.clone()
    } else {
        Table::from_parts(Arc::new(rows), by_id)
    }
}

static EMPTY: std::sync::LazyLock<IndexMap<String, super::Row>> =
    std::sync::LazyLock::new(IndexMap::new);

/// A table's held rows, in order (none once the tables went).
fn rows_of(tables: &HashMap<SyncTable, Collection>, t: SyncTable) -> &IndexMap<String, super::Row> {
    tables.get(&t).map_or(&*EMPTY, |c| &c.landed.rows)
}

/// One table's pool and its list, kept while no shown row changed.
struct Out<T> {
    pool: Pool<T>,
    list: Arc<Vec<T>>,
}

impl<T> Default for Out<T> {
    fn default() -> Self {
        Self {
            pool: Pool::default(),
            list: Arc::new(Vec::new()),
        }
    }
}

impl<T: PartialEq + Clone> Out<T> {
    /// The list after the table's changes (`shape` orders a built list).
    fn get(
        &mut self,
        tables: &mut HashMap<SyncTable, Collection>,
        t: SyncTable,
        convert: Convert<'_, T>,
        changes: &mut Changes,
        shape: impl FnOnce(Vec<T>) -> Vec<T>,
    ) -> Arc<Vec<T>> {
        let Some(synced) = self.pool.sync(tables.get_mut(&t), convert) else {
            return self.list.clone();
        };
        if !synced.changed() {
            return self.list.clone();
        }
        changes.note(t, &synced);
        let next = shape(self.pool.list(rows_of(tables, t)));
        // A row that changed makes a new list; a rebuild or a move may have changed nothing.
        self.list = if synced.full || synced.moved {
            reuse(&self.list, next)
        } else {
            Arc::new(next)
        };
        self.list.clone()
    }
}

/// One table's pool as a table of shared rows (what an index reads), and its list for the
/// snapshot when it carries one.
struct Tab<T> {
    pool: Pool<T>,
    table: Table<T>,
    list: Arc<Vec<T>>,
}

impl<T> Default for Tab<T> {
    fn default() -> Self {
        Self {
            pool: Pool::default(),
            table: Table::default(),
            list: Arc::new(Vec::new()),
        }
    }
}

impl<T: PartialEq + RowId> Tab<T> {
    /// The table after the table's changes (`shape` orders its rows). Answers whether it changed.
    fn sync(
        &mut self,
        tables: &mut HashMap<SyncTable, Collection>,
        t: SyncTable,
        convert: Convert<'_, T>,
        changes: &mut Changes,
        shape: impl FnOnce(&mut [Arc<T>]),
    ) -> bool {
        let Some(synced) = self.pool.sync(tables.get_mut(&t), convert) else {
            return false;
        };
        if !synced.changed() {
            return false;
        }
        changes.note(t, &synced);
        let rows = rows_of(tables, t);
        let mut list = Vec::with_capacity(self.table.len() + 1);
        self.pool.each(rows, |r| list.push(r.clone()));
        shape(&mut list);
        let before = self.table.clone();
        self.table = if synced.full || synced.moved {
            let by_id = list
                .iter()
                .filter_map(|r| Some((Arc::from(r.row_id()), self.pool.entry(r.row_id())?)))
                .collect();
            reuse_table(&self.table, list, by_id)
        } else {
            let mut by_id = self.table.by_id().clone();
            for (id, _) in &synced.upserted {
                match self.pool.entry(id) {
                    Some(e) => {
                        by_id.insert(Arc::from(id.as_str()), e);
                    }
                    None => {
                        by_id.remove(id.as_str());
                    }
                }
            }
            for id in &synced.removed {
                by_id.remove(id.as_str());
            }
            Table::from_parts(Arc::new(list), by_id)
        };
        !before.ptr_eq(&self.table)
    }

    /// The snapshot's list of owned rows, made again only when the table changed.
    fn list(&mut self, changed: bool) -> Arc<Vec<T>>
    where
        T: Clone,
    {
        if changed {
            self.list = Arc::new(self.table.iter().map(|r| T::clone(r)).collect());
        }
        self.list.clone()
    }
}

fn same<T>(list: Vec<T>) -> Vec<T> {
    list
}

fn as_is<T>(_: &mut [Arc<T>]) {}

fn ok<T, E>(r: Result<T, E>) -> Option<T> {
    r.ok()
}

/// Projects and tasks, split into live and archived (TV-U6): the archived side is rebuilt only
/// when an archived task changed or the archived projects did.
#[derive(Default)]
struct Split {
    tasks: Pool<Task>,
    buckets: Out<Bucket>,
    /// Archived projects (system ones never are).
    archived: HashSet<String>,
    live_tasks: Table<Task>,
    archived_tasks: Table<Task>,
    live_buckets: Arc<Vec<Bucket>>,
    archived_buckets: Arc<Vec<Bucket>>,
}

impl Split {
    fn build(
        &mut self,
        tables: &mut HashMap<SyncTable, Collection>,
        tz: &TimeZone,
        changes: &mut Changes,
    ) {
        let before = self.buckets.list.clone();
        let buckets = self.buckets.get(
            tables,
            SyncTable::Buckets,
            &|v| ok(rows::bucket_row_to_model(v)),
            changes,
            same,
        );
        let mut resplit = false;
        if !Arc::ptr_eq(&before, &buckets) {
            let archived: HashSet<String> = buckets
                .iter()
                .filter(|b| b.archived_at.is_some() && !b.is_system)
                .map(|b| b.id.clone())
                .collect();
            resplit = archived != self.archived;
            self.archived = archived;
            let (ab, lb): (Vec<Bucket>, Vec<Bucket>) = buckets
                .iter()
                .cloned()
                .partition(|b| self.archived.contains(&b.id));
            self.live_buckets = reuse(&self.live_buckets, lb);
            self.archived_buckets = reuse(&self.archived_buckets, ab);
        }
        let synced = self.tasks.sync(tables.get_mut(&SyncTable::Tasks), &|v| {
            ok(rows::task_row_to_model(v, tz))
        });
        // Which side to build again, and whether it is built whole (and may come out the same).
        let (mut live, mut archived, mut whole) = (false, false, false);
        if resplit {
            changes.full_table(SyncTable::Tasks);
            (live, archived, whole) = (true, true, true);
        }
        let mut ids: Vec<&str> = Vec::new();
        if let Some(synced) = synced.as_ref().filter(|s| s.changed()) {
            changes.note(SyncTable::Tasks, synced);
            if synced.full || synced.moved {
                (live, archived, whole) = (true, true, true);
            } else {
                let mut side = |was_archived: bool| {
                    if was_archived {
                        archived = true;
                    } else {
                        live = true;
                    }
                };
                for (id, was) in &synced.upserted {
                    if let Some(task) = self.tasks.get(id) {
                        side(self.archived.contains(&task.bucket_id));
                    }
                    if *was {
                        side(self.archived_tasks.contains(id));
                    }
                    ids.push(id);
                }
                for id in &synced.removed {
                    side(self.archived_tasks.contains(id));
                    ids.push(id);
                }
            }
        }
        if !live && !archived {
            return;
        }
        let rows = rows_of(tables, SyncTable::Tasks);
        let (mut lt, mut at) = (Vec::new(), Vec::new());
        if live {
            lt.reserve(self.live_tasks.len() + 1);
        }
        self.tasks.each(rows, |t| {
            if self.archived.contains(&t.bucket_id) {
                if archived {
                    at.push(t.clone());
                }
            } else if live {
                lt.push(t.clone());
            }
        });
        if whole {
            let by_id = |list: &[Arc<Task>]| -> ById<Task> {
                list.iter()
                    .filter_map(|t| Some((Arc::from(t.id.as_str()), self.tasks.entry(&t.id)?)))
                    .collect()
            };
            if live {
                let ids = by_id(&lt);
                self.live_tasks = reuse_table(&self.live_tasks, lt, ids);
            }
            if archived {
                let ids = by_id(&at);
                self.archived_tasks = reuse_table(&self.archived_tasks, at, ids);
            }
            return;
        }
        // Per changed id: each side's map takes the rows now on it and lets the others go.
        let (mut lm, mut am) = (
            self.live_tasks.by_id().clone(),
            self.archived_tasks.by_id().clone(),
        );
        for id in ids {
            let entry = self.tasks.entry(id);
            let on_archived = entry
                .as_ref()
                .is_some_and(|e| self.archived.contains(&e.row.bucket_id));
            match entry {
                Some(e) if on_archived => {
                    lm.remove(id);
                    am.insert(Arc::from(id), e);
                }
                Some(e) => {
                    am.remove(id);
                    lm.insert(Arc::from(id), e);
                }
                None => {
                    lm.remove(id);
                    am.remove(id);
                }
            }
        }
        if live {
            self.live_tasks = Table::from_parts(Arc::new(lt), lm);
        }
        if archived {
            self.archived_tasks = Table::from_parts(Arc::new(at), am);
        }
    }
}

/// The typed lists, each kept while its table's shown rows didn't change, and the indexes.
#[derive(Default)]
pub(super) struct Lists {
    split: Split,
    tags: Tab<Tag>,
    tag_links: Tab<TagLink>,
    relations: Tab<TaskRelation>,
    statuses: Out<ProjectStatus>,
    areas: Out<Area>,
    sections: Out<Section>,
    teams: Out<Team>,
    team_members: Out<TeamMember>,
    queue: Tab<TaskQueueEntry>,
    completions: Out<TaskCompletion>,
    sessions: Out<TaskSession>,
    reminders: Out<TaskReminder>,
    waiting: Tab<TaskWaitingEntry>,
    agent_sessions: Out<AgentSession>,
    views: Out<Value>,
    comments: Out<(String, bool)>,
    comment_counts: Arc<HashMap<String, usize>>,
    attachments: Out<(String, bool)>,
    attachment_counts: Arc<HashMap<String, usize>>,
    /// `None` until the first build makes them whole.
    indexes: Option<TaskIndexes>,
}

fn counts(marks: &[(String, bool)]) -> HashMap<String, usize> {
    let mut out = HashMap::new();
    for (task, live) in marks {
        if *live {
            *out.entry(task.clone()).or_insert(0) += 1;
        }
    }
    out
}

/// The queue in line-up order (`sort_queue_entries`, over shared rows).
fn sort_queue(rows: &mut [Arc<TaskQueueEntry>]) {
    rows.sort_by(|a, b| {
        (a.user_id.as_bytes(), a.position.as_bytes(), a.id.as_bytes()).cmp(&(
            b.user_id.as_bytes(),
            b.position.as_bytes(),
            b.id.as_bytes(),
        ))
    });
}

impl Lists {
    /// The lists after the tables' changes (the flags are the caller's); what changed goes into
    /// `pending`.
    pub(super) fn build(
        &mut self,
        tables: &mut HashMap<SyncTable, Collection>,
        tz: &TimeZone,
        base: Snapshot,
        pending: &mut Changes,
    ) -> Snapshot {
        let mut local = Changes::since(pending.base, false);
        let snap = self.assemble(tables, tz, base, &mut local);
        pending.absorb(&local);
        let t = index::Tables {
            tasks: &snap.tasks,
            tag_links: &self.tag_links.table,
            relations: &self.relations.table,
            waiting: &self.waiting.table,
            queue: &self.queue.table,
        };
        let indexes = match self.indexes.as_mut() {
            Some(ix) => {
                let ch = index::Changes {
                    full: local.full,
                    tasks: local.table(SyncTable::Tasks),
                    tag_links: local.table(SyncTable::TagLinks),
                    relations: local.table(SyncTable::Relations),
                    waiting: local.table(SyncTable::Waiting),
                    queue: local.table(SyncTable::Queue),
                };
                ix.apply(&ch, &t);
                ix
            }
            None => self.indexes.insert(TaskIndexes::rebuild(&t)),
        };
        Snapshot {
            indexes: indexes.clone(),
            ..snap
        }
    }

    fn assemble(
        &mut self,
        tables: &mut HashMap<SyncTable, Collection>,
        tz: &TimeZone,
        base: Snapshot,
        ch: &mut Changes,
    ) -> Snapshot {
        self.split.build(tables, tz, ch);
        let before = self.comments.list.clone();
        let comments = self.comments.get(
            tables,
            SyncTable::Comments,
            &|v| {
                ok(rows::comment_mark_row_to_model(v)).map(|c| (c.task_id, c.deleted_at.is_none()))
            },
            ch,
            same,
        );
        if !Arc::ptr_eq(&before, &comments) {
            self.comment_counts = reuse_map(&self.comment_counts, counts(&comments));
        }
        let before = self.attachments.list.clone();
        let files = self.attachments.get(
            tables,
            SyncTable::Attachments,
            &|v| {
                ok(rows::attachment_mark_row_to_model(v))
                    .filter(|f| f.status == "ready")
                    .map(|f| (f.task_id, f.deleted_at.is_none()))
            },
            ch,
            same,
        );
        if !Arc::ptr_eq(&before, &files) {
            self.attachment_counts = reuse_map(&self.attachment_counts, counts(&files));
        }
        self.tags.sync(
            tables,
            SyncTable::Tags,
            &|v| ok(rows::tag_row_to_model(v)),
            ch,
            as_is,
        );
        let c = self.tag_links.sync(
            tables,
            SyncTable::TagLinks,
            &|v| ok(rows::tag_link_row_to_model(v)),
            ch,
            as_is,
        );
        let tag_links = self.tag_links.list(c);
        let c = self.relations.sync(
            tables,
            SyncTable::Relations,
            &|v| ok(rows::task_relation_row_to_model(v)),
            ch,
            as_is,
        );
        let relations = self.relations.list(c);
        let c = self.queue.sync(
            tables,
            SyncTable::Queue,
            &|v| ok(rows::task_queue_row_to_model(v)),
            ch,
            sort_queue,
        );
        let queue = self.queue.list(c);
        let c = self.waiting.sync(
            tables,
            SyncTable::Waiting,
            &|v| ok(rows::task_waiting_row_to_model(v)),
            ch,
            as_is,
        );
        let waiting = self.waiting.list(c);
        Snapshot {
            tasks: self.split.live_tasks.clone(),
            buckets: self.split.live_buckets.clone(),
            archived_tasks: self.split.archived_tasks.clone(),
            archived_buckets: self.split.archived_buckets.clone(),
            tags: self.tags.table.clone(),
            tag_links,
            relations,
            statuses: self.statuses.get(
                tables,
                SyncTable::Statuses,
                &|v| ok(rows::project_status_row_to_model(v)),
                ch,
                same,
            ),
            areas: self.areas.get(
                tables,
                SyncTable::Areas,
                &|v| ok(rows::area_row_to_model(v)),
                ch,
                same,
            ),
            sections: self.sections.get(
                tables,
                SyncTable::Sections,
                &|v| ok(rows::section_row_to_model(v)),
                ch,
                same,
            ),
            teams: self.teams.get(
                tables,
                SyncTable::Teams,
                &|v| ok(rows::team_row_to_model(v)),
                ch,
                same,
            ),
            team_members: self.team_members.get(
                tables,
                SyncTable::TeamMembers,
                &|v| ok(rows::team_member_row_to_model(v)),
                ch,
                same,
            ),
            queue,
            completions: self.completions.get(
                tables,
                SyncTable::Completions,
                &|v| ok(rows::task_completion_row_to_model(v)),
                ch,
                same,
            ),
            sessions: self.sessions.get(
                tables,
                SyncTable::Sessions,
                &|v| ok(rows::task_session_row_to_model(v)),
                ch,
                same,
            ),
            reminders: self.reminders.get(
                tables,
                SyncTable::Reminders,
                &|v| ok(rows::task_reminder_row_to_model(v)),
                ch,
                same,
            ),
            waiting,
            agent_sessions: self.agent_sessions.get(
                tables,
                SyncTable::AgentSessions,
                &|v| ok(rows::agent_session_row_to_model(v)),
                ch,
                same,
            ),
            views: self
                .views
                .get(tables, SyncTable::Views, &|v| Some(v.clone()), ch, same),
            comment_counts: self.comment_counts.clone(),
            attachment_counts: self.attachment_counts.clone(),
            ..base
        }
    }
}

fn reuse_map(
    old: &Arc<HashMap<String, usize>>,
    next: HashMap<String, usize>,
) -> Arc<HashMap<String, usize>> {
    if **old == next {
        old.clone()
    } else {
        Arc::new(next)
    }
}
