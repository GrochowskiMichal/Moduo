//! What every reader gets (\`store.ts\` \`StoreSnapshot\`, :157-215, and \`buildSnapshot\`): an
//! immutable \`Arc<Snapshot>\`, swapped whole on every change and sent on a watch channel.
//!
//! The trap it exists for: a view redraws when a list's identity changes, so each list keeps its
//! \`Arc\` while its rows do (a task edit keeps both project lists; a project rename keeps both task
//! lists unless the archived set changed). Rows that don't read are dropped, never shown half.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use indexmap::IndexMap;
use jiff::tz::TimeZone;
use moduo_contracts::model::{
    AgentSession, Area, Bucket, ProjectStatus, Section, Tag, TagLink, Task, TaskCompletion,
    TaskQueueEntry, TaskRelation, TaskReminder, TaskSession, TaskWaitingEntry, Team, TeamMember,
};
use moduo_contracts::task_rows as rows;
use moduo_sync_kernel::collection::Truncation;
use serde_json::Value;

use super::pool::{Convert, Pool, Synced};
use super::Table;
use crate::reads::{sort_queue_entries, SyncTable};

/// One person's Tasks in one workspace, as shown. Shared until the next change: never mutated.
#[derive(Clone, Debug, Default)]
pub struct Snapshot {
    pub workspace_id: String,
    pub user_id: String,
    /// The first answer is in (the device copy or the server). Before it, views show a skeleton.
    pub loaded: bool,
    /// A first load failed with nothing on the device to show.
    pub error: Option<String>,
    /// A later read failed (not the network): what's shown may be out of date.
    pub sync_error: Option<String>,
    /// Showing the device copy; the server hasn't answered yet this session.
    pub from_cache: bool,
    /// Done, Won't do and Backlog tasks have been read too.
    pub rest_loaded: bool,
    pub offline: bool,
    /// Writes waiting to be sent (the outbox is NT-8: always 0 here).
    pub pending: usize,
    /// Every read cut at its ceiling: non-empty must be shown.
    pub truncated: Vec<Truncation>,
    /// Live projects and their tasks; archived ones ride apart (TV-U6).
    pub tasks: Arc<Vec<Task>>,
    pub buckets: Arc<Vec<Bucket>>,
    pub archived_tasks: Arc<Vec<Task>>,
    pub archived_buckets: Arc<Vec<Bucket>>,
    pub tags: Arc<Vec<Tag>>,
    pub tag_links: Arc<Vec<TagLink>>,
    pub relations: Arc<Vec<TaskRelation>>,
    pub statuses: Arc<Vec<ProjectStatus>>,
    pub areas: Arc<Vec<Area>>,
    pub sections: Arc<Vec<Section>>,
    pub teams: Arc<Vec<Team>>,
    pub team_members: Arc<Vec<TeamMember>>,
    /// Every queue row I can see, in line-up order.
    pub queue: Arc<Vec<TaskQueueEntry>>,
    pub completions: Arc<Vec<TaskCompletion>>,
    pub sessions: Arc<Vec<TaskSession>>,
    pub reminders: Arc<Vec<TaskReminder>>,
    pub waiting: Arc<Vec<TaskWaitingEntry>>,
    pub agent_sessions: Arc<Vec<AgentSession>>,
    /// Saved views, as the server sent them (their model comes with the views block).
    pub views: Arc<Vec<Value>>,
    /// Live comments per task.
    pub comment_counts: Arc<HashMap<String, usize>>,
    /// Finished files per task.
    pub attachment_counts: Arc<HashMap<String, usize>>,
    /// This snapshot's number: one more for every snapshot the store builds.
    pub rev: u64,
    /// What changed since the snapshot `changes.base`, per table.
    pub changes: Arc<Changes>,
}

/// What changed between two snapshots, per table (step 2 of the native perf plan). A reader that
/// last saw snapshot `base` redoes only these ids; one that saw another, or finds `full`, rebuilds.
/// Nothing is ever inferred: no table here means the table didn't change.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Changes {
    /// The snapshot these count from (its `rev`).
    pub base: u64,
    /// Everything may have changed (the first snapshot): rebuild.
    pub full: bool,
    pub tables: HashMap<SyncTable, TableChanges>,
}

impl Default for Changes {
    /// No base to count from: everything.
    fn default() -> Self {
        Self::since(0, true)
    }
}

/// One table's changes. Ids name rows by the table's `id` (the tasks' split into live and
/// archived lists is the reader's).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TableChanges {
    /// Read whole, or every row's place may have moved: rebuild what reads this table.
    pub full: bool,
    /// Rows shown new or changed.
    pub upserted: HashSet<String>,
    /// Rows no longer shown.
    pub removed: HashSet<String>,
}

impl Changes {
    pub(super) fn since(base: u64, full: bool) -> Self {
        Self {
            base,
            full,
            tables: HashMap::new(),
        }
    }

    /// Whether `table` must be read again whole (the first snapshot, or it says so).
    pub fn rebuild(&self, table: SyncTable) -> bool {
        self.full || self.tables.get(&table).is_some_and(|t| t.full)
    }

    fn note(&mut self, table: SyncTable, synced: &Synced) {
        let t = self.tables.entry(table).or_default();
        if synced.full || synced.moved {
            t.full = true;
        }
        for (id, _) in &synced.upserted {
            t.removed.remove(id);
            t.upserted.insert(id.clone());
        }
        for id in &synced.removed {
            t.upserted.remove(id);
            t.removed.insert(id.clone());
        }
    }

    fn full_table(&mut self, table: SyncTable) {
        self.tables.entry(table).or_default().full = true;
    }
}

/// `next` as an `Arc`, or `old` when it holds the same rows.
fn reuse<T: PartialEq>(old: &Arc<Vec<T>>, next: Vec<T>) -> Arc<Vec<T>> {
    if **old == next {
        old.clone()
    } else {
        Arc::new(next)
    }
}

static EMPTY: std::sync::LazyLock<IndexMap<String, super::Row>> =
    std::sync::LazyLock::new(IndexMap::new);

/// A table's held rows, in order (none once the tables went).
fn rows_of(tables: &HashMap<SyncTable, Table>, t: SyncTable) -> &IndexMap<String, super::Row> {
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
        tables: &mut HashMap<SyncTable, Table>,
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

fn same<T>(list: Vec<T>) -> Vec<T> {
    list
}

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
    /// Tasks in `archived_tasks`.
    archived_ids: HashSet<String>,
    live_tasks: Arc<Vec<Task>>,
    archived_tasks: Arc<Vec<Task>>,
    live_buckets: Arc<Vec<Bucket>>,
    archived_buckets: Arc<Vec<Bucket>>,
}

impl Split {
    fn build(
        &mut self,
        tables: &mut HashMap<SyncTable, Table>,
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
        // Which side to build again, and whether it may come out the same.
        let (mut live, mut archived, mut compare) = (false, false, false);
        if resplit {
            changes.full_table(SyncTable::Tasks);
            (live, archived, compare) = (true, true, true);
        }
        if let Some(synced) = synced.filter(Synced::changed) {
            changes.note(SyncTable::Tasks, &synced);
            if synced.full || synced.moved {
                (live, archived, compare) = (true, true, true);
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
                        side(self.archived_ids.contains(id));
                    }
                }
                for id in &synced.removed {
                    side(self.archived_ids.contains(id));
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
        let mut ids = HashSet::new();
        self.tasks.each(rows, |t| {
            if self.archived.contains(&t.bucket_id) {
                if archived {
                    ids.insert(t.id.clone());
                    at.push(Task::clone(t));
                }
            } else if live {
                lt.push(Task::clone(t));
            }
        });
        let fresh = |old: &Arc<Vec<Task>>, next: Vec<Task>| {
            if compare {
                reuse(old, next)
            } else {
                Arc::new(next)
            }
        };
        if live {
            self.live_tasks = fresh(&self.live_tasks, lt);
        }
        if archived {
            self.archived_tasks = fresh(&self.archived_tasks, at);
            self.archived_ids = ids;
        }
    }
}

/// The typed lists, each kept while its table's shown rows didn't change.
#[derive(Default)]
pub(super) struct Lists {
    split: Split,
    tags: Out<Tag>,
    tag_links: Out<TagLink>,
    relations: Out<TaskRelation>,
    statuses: Out<ProjectStatus>,
    areas: Out<Area>,
    sections: Out<Section>,
    teams: Out<Team>,
    team_members: Out<TeamMember>,
    queue: Out<TaskQueueEntry>,
    completions: Out<TaskCompletion>,
    sessions: Out<TaskSession>,
    reminders: Out<TaskReminder>,
    waiting: Out<TaskWaitingEntry>,
    agent_sessions: Out<AgentSession>,
    views: Out<Value>,
    comments: Out<(String, bool)>,
    comment_counts: Arc<HashMap<String, usize>>,
    attachments: Out<(String, bool)>,
    attachment_counts: Arc<HashMap<String, usize>>,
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

impl Lists {
    /// The lists after the tables' changes (the flags are the caller's); what changed goes into
    /// `changes`.
    pub(super) fn build(
        &mut self,
        tables: &mut HashMap<SyncTable, Table>,
        tz: &TimeZone,
        base: Snapshot,
        changes: &mut Changes,
    ) -> Snapshot {
        self.split.build(tables, tz, changes);
        let ch = changes;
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
        Snapshot {
            tasks: self.split.live_tasks.clone(),
            buckets: self.split.live_buckets.clone(),
            archived_tasks: self.split.archived_tasks.clone(),
            archived_buckets: self.split.archived_buckets.clone(),
            tags: self.tags.get(
                tables,
                SyncTable::Tags,
                &|v| ok(rows::tag_row_to_model(v)),
                ch,
                same,
            ),
            tag_links: self.tag_links.get(
                tables,
                SyncTable::TagLinks,
                &|v| ok(rows::tag_link_row_to_model(v)),
                ch,
                same,
            ),
            relations: self.relations.get(
                tables,
                SyncTable::Relations,
                &|v| ok(rows::task_relation_row_to_model(v)),
                ch,
                same,
            ),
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
            queue: self.queue.get(
                tables,
                SyncTable::Queue,
                &|v| ok(rows::task_queue_row_to_model(v)),
                ch,
                sort_queue_entries,
            ),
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
            waiting: self.waiting.get(
                tables,
                SyncTable::Waiting,
                &|v| ok(rows::task_waiting_row_to_model(v)),
                ch,
                same,
            ),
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
