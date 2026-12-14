//! The Tasks reads' shapes (NT-5, `runtime.web.tasks.ts` `SYNC_SOURCES` to `searchTasksOnServer`):
//! the 19 synced tables with their names, caps and filters, what a read asks for and what it
//! answers. The reads themselves (the PostgREST calls) live in the adapter,
//! `moduo_tasks_supabase::reads` (NB-1): this crate names no backend for them.
//!
//! The traps these shapes carry:
//! - PostgREST cuts every answer at 1000 rows without a word, so every read pages by key and asks
//!   for one row past its cap: more than the cap is a `Truncation` the store shows, never a quiet loss.
//! - Rows you lose access to never appear in a delta (`ids` and the grant feed are for that),
//!   and a hard-delete table's deletes are only in `sync_tombstones`: its two streams share one
//!   cursor that stops at the earlier cut.

use moduo_contracts::model::TaskQueueEntry;
use moduo_contracts::task_rows::RowError;
use moduo_sync_kernel::collection::Truncation;
use serde_json::Value;

/// PostgREST's per-request row ceiling (`db-max-rows`, `paged-select.ts`).
pub const PGRST_MAX_ROWS: usize = 1000;
/// One delta read; past it the store reads again from where it stopped.
pub const SYNC_DELTA_CAP: usize = 5000;
/// The access check: every live id of a table.
pub const SYNC_IDS_CAP: usize = 50000;
/// Done, Won't do and Backlog tasks, read after the open ones.
pub const CLOSED_TASKS_CAP: usize = 20000;
/// How many ids one `id=in.(…)` read carries.
pub const IDS_PER_READ: usize = 150;
/// The open categories (TV-D9): what the store reads first.
pub const OPEN_CATEGORIES: [&str; 2] = ["todo", "in_progress"];

/// One synced table, as the store names it (`SyncTableName`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SyncTable {
    Tasks,
    Buckets,
    Statuses,
    Completions,
    Tags,
    Comments,
    Queue,
    TagLinks,
    Relations,
    Areas,
    Sections,
    Teams,
    TeamMembers,
    Sessions,
    Reminders,
    Waiting,
    Views,
    AgentSessions,
    Attachments,
}

/// Where a table is read from (`SyncSource`, without the mapper: the caller passes it).
#[derive(Clone, Copy, Debug)]
pub struct Source {
    pub table: &'static str,
    pub select: &'static str,
    pub cap: usize,
    /// A hard-delete table: no `deleted_at`, its deletes are in `sync_tombstones`.
    pub tombstones: bool,
    /// The truncation scope (a plural noun the UI shows).
    pub scope: &'static str,
    /// Extra `eq` filters.
    pub filter: &'static [(&'static str, &'static str)],
}

const fn src(table: &'static str, cap: usize, scope: &'static str) -> Source {
    Source {
        table,
        select: "*",
        cap,
        tombstones: false,
        scope,
        filter: &[],
    }
}

const fn graves(mut s: Source) -> Source {
    s.tombstones = true;
    s
}

impl SyncTable {
    pub const ALL: [SyncTable; 19] = [
        SyncTable::Tasks,
        SyncTable::Buckets,
        SyncTable::Statuses,
        SyncTable::Completions,
        SyncTable::Tags,
        SyncTable::Comments,
        SyncTable::Queue,
        SyncTable::TagLinks,
        SyncTable::Relations,
        SyncTable::Areas,
        SyncTable::Sections,
        SyncTable::Teams,
        SyncTable::TeamMembers,
        SyncTable::Sessions,
        SyncTable::Reminders,
        SyncTable::Waiting,
        SyncTable::Views,
        SyncTable::AgentSessions,
        SyncTable::Attachments,
    ];

    pub const fn source(self) -> Source {
        match self {
            SyncTable::Tasks => src("tasks", 5000, "tasks"),
            SyncTable::Buckets => src("buckets", 500, "buckets"),
            SyncTable::Statuses => src("project_statuses", 10000, "statuses"),
            SyncTable::Completions => src("task_completions", 20000, "completions"),
            SyncTable::Tags => src("tags", 1000, "tags"),
            SyncTable::Comments => Source {
                select: "id,entity_id,updated_at,deleted_at",
                filter: &[("entity_type", "task")],
                ..src("comments", 20000, "comments")
            },
            SyncTable::Queue => graves(src("task_queue", 5000, "queued tasks")),
            SyncTable::TagLinks => graves(src("tag_links", 10000, "tag assignments")),
            SyncTable::Relations => graves(src("task_relations", 10000, "task dependencies")),
            SyncTable::Areas => src("areas", 500, "areas"),
            SyncTable::Sections => src("sections", 10000, "sections"),
            SyncTable::Teams => src("teams", 500, "teams"),
            SyncTable::TeamMembers => src("team_members", 5000, "team members"),
            SyncTable::Sessions => src("task_sessions", 20000, "work sessions"),
            SyncTable::Reminders => src("task_reminders", 10000, "reminders"),
            SyncTable::Waiting => src("task_waiting", 10000, "waiting entries"),
            SyncTable::Views => src("task_views", 2000, "saved views"),
            SyncTable::AgentSessions => src("agent_sessions", 10000, "agent sessions"),
            SyncTable::Attachments => Source {
                select: "id,entity_id,status,updated_at,deleted_at",
                filter: &[("entity_type", "task"), ("status", "ready")],
                ..src("attachments", 20000, "attachments")
            },
        }
    }
}

/// Tasks' first load comes in two parts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    /// To do and In progress.
    Open,
    /// Everything else (Done, Won't do, Backlog), read after the open ones.
    Rest,
}

/// What to read (`SyncReadInput`).
#[derive(Clone, Debug)]
pub struct ReadInput {
    pub workspace_id: String,
    pub table: SyncTable,
    /// `None`: the live rows. A server stamp: every row changed at or after it, deleted ones too.
    pub since: Option<String>,
    /// Tasks, first load only.
    pub part: Option<Part>,
    /// Only these rows (live ones): what the access check found you can see now.
    pub ids: Option<Vec<String>>,
}

impl ReadInput {
    pub fn new(workspace_id: &str, table: SyncTable) -> Self {
        ReadInput {
            workspace_id: workspace_id.into(),
            table,
            since: None,
            part: None,
            ids: None,
        }
    }

    pub fn since(mut self, stamp: &str) -> Self {
        self.since = Some(stamp.into());
        self
    }

    pub fn part(mut self, part: Part) -> Self {
        self.part = Some(part);
        self
    }

    pub fn ids(mut self, ids: Vec<String>) -> Self {
        self.ids = Some(ids);
        self
    }
}

/// What a read gives back (`SyncReadResult`).
#[derive(Clone, Debug, PartialEq)]
pub struct ReadResult<R> {
    /// Live rows, mapped (rows that couldn't be read are dropped).
    pub rows: Vec<R>,
    /// Ids of rows deleted since `since` (soft deletes, or tombstones of hard ones).
    pub deleted: Vec<String>,
    /// The next delta's cursor: the newest stamp read, or the earlier cut of two streams.
    pub max_updated_at: Option<String>,
    /// Set when the read stopped at its ceiling.
    pub truncated: Option<Truncation>,
}

/// Every live id of a table (`SyncIdsResult`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IdsResult {
    pub ids: Vec<String>,
    pub complete: bool,
}

/// One change in who sees what (`AccessChange`). It names the thing, never its contents.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AccessChange {
    pub id: String,
    /// Read laxly: a type this build doesn't know is `Workspace` (check everything).
    pub resource_type: moduo_contracts::vocab::AccessChangeResource,
    pub resource_id: String,
    pub changed_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AccessResult {
    pub changes: Vec<AccessChange>,
    /// The next read's cursor.
    pub max_changed_at: Option<String>,
    pub supported: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchResult {
    /// Matching task ids, newest change first.
    pub ids: Vec<String>,
    pub supported: bool,
}

/// Map rows, dropping the ones that don't read (`mapKnownRows`).
pub fn map_known_rows<R>(rows: Vec<Value>, map: impl Fn(&Value) -> Result<R, RowError>) -> Vec<R> {
    rows.iter().filter_map(|r| map(r).ok()).collect()
}

/// The queue's order: by person, then position bytewise (as the database's `C` collation), then id.
pub fn sort_queue_entries(mut entries: Vec<TaskQueueEntry>) -> Vec<TaskQueueEntry> {
    entries.sort_by(|a, b| {
        (a.user_id.as_bytes(), a.position.as_bytes(), a.id.as_bytes()).cmp(&(
            b.user_id.as_bytes(),
            b.position.as_bytes(),
            b.id.as_bytes(),
        ))
    });
    entries
}
