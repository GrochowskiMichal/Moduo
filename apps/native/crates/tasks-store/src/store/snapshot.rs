//! What every reader gets (\`store.ts\` \`StoreSnapshot\`, :157-215, and \`buildSnapshot\`): an
//! immutable \`Arc<Snapshot>\`, swapped whole on every change and sent on a watch channel.
//!
//! The trap it exists for: a view redraws when a list's identity changes, so each list keeps its
//! \`Arc\` while its rows do (a task edit keeps both project lists; a project rename keeps both task
//! lists unless the archived set changed). Rows that don't read are dropped, never shown half.

use std::collections::HashMap;
use std::sync::Arc;

use moduo_contracts::model::{
    AgentSession, Area, Bucket, ProjectStatus, Section, Tag, TagLink, Task, TaskCompletion,
    TaskQueueEntry, TaskRelation, TaskReminder, TaskSession, TaskWaitingEntry, Team, TeamMember,
};
use moduo_sync_kernel::collection::Truncation;
pub use moduo_tasks_core::index::{TableChanges, TaskIndexes};
pub use moduo_tasks_core::table::Table;
use serde_json::Value;

use super::pool::Synced;
use crate::reads::SyncTable;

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
    /// Live projects and their tasks; archived ones ride apart (TV-U6). Shared rows, in the
    /// store's order and by id.
    pub tasks: Table<Task>,
    pub buckets: Arc<Vec<Bucket>>,
    pub archived_tasks: Table<Task>,
    pub archived_buckets: Arc<Vec<Bucket>>,
    pub tags: Table<Tag>,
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
    /// Tags, children, project counts, relations, queue rows and assignees per task (step 3 of
    /// the native perf plan): built on the store's thread, never by a view.
    pub indexes: TaskIndexes,
    /// This snapshot's number: one more for every snapshot the store builds.
    pub rev: u64,
    /// Which store built it (a number per store, 0 for one made by hand): revs and changes count
    /// within one store only.
    pub store: u64,
    /// What changed since the snapshot `changes.base`, per table.
    pub changes: Arc<Changes>,
}

impl Snapshot {
    /// This snapshot with its indexes built whole from its own lists: a snapshot made by hand (a
    /// test's, a fixture's) carries none until this. The store's own are kept per change.
    pub fn indexed(mut self) -> Self {
        fn table<T: Clone + moduo_tasks_core::table::RowId>(rows: &[T]) -> Table<T> {
            rows.iter().cloned().collect()
        }
        let (tag_links, relations, waiting, queue) = (
            table(&self.tag_links),
            table(&self.relations),
            table(&self.waiting),
            table(&self.queue),
        );
        self.indexes = TaskIndexes::rebuild(&moduo_tasks_core::index::Tables {
            tasks: &self.tasks,
            tag_links: &tag_links,
            relations: &relations,
            waiting: &waiting,
            queue: &queue,
        });
        self
    }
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
    /// What the snapshot published at `base` had changed since its own base (without its own
    /// `before`): a reader one publish behind follows both (native perf plan, step 4).
    pub before: Option<Arc<Changes>>,
}

impl Default for Changes {
    /// No base to count from: everything.
    fn default() -> Self {
        Self::since(0, true)
    }
}

impl Changes {
    pub(super) fn since(base: u64, full: bool) -> Self {
        Self {
            base,
            full,
            tables: HashMap::new(),
            before: None,
        }
    }

    /// The changes after publishing a snapshot with `published` changes at `rev`: none yet,
    /// and the published ones kept as `before`.
    pub(super) fn after_publish(rev: u64, published: &Changes) -> Self {
        Self {
            before: Some(Arc::new(Changes {
                before: None,
                ..published.clone()
            })),
            ..Self::since(rev, false)
        }
    }

    /// Whether `table` must be read again whole (the first snapshot, or it says so).
    pub fn rebuild(&self, table: SyncTable) -> bool {
        self.full || self.tables.get(&table).is_some_and(|t| t.full)
    }

    /// What this table changed, for the indexes.
    pub fn table(&self, table: SyncTable) -> Option<&TableChanges> {
        self.tables.get(&table)
    }

    /// `later`'s changes on top of these (what a reader that saw neither must redo).
    pub(super) fn absorb(&mut self, later: &Changes) {
        self.full |= later.full;
        for (table, c) in &later.tables {
            let t = self.tables.entry(*table).or_default();
            t.full |= c.full;
            for id in &c.upserted {
                t.removed.remove(id);
                t.upserted.insert(id.clone());
            }
            for id in &c.removed {
                t.upserted.remove(id);
                t.removed.insert(id.clone());
            }
        }
    }

    pub(super) fn note(&mut self, table: SyncTable, synced: &Synced) {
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

    pub(super) fn full_table(&mut self, table: SyncTable) {
        self.tables.entry(table).or_default().full = true;
    }
}
