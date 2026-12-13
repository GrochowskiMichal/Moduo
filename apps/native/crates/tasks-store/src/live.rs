//! Live Tasks (NT-7, `apps/app/src/features/tasks/live.ts`): which tables Realtime carries, what
//! the store hears (`TasksLiveEvent`), and whether a row reads as its table's model. No backend
//! here: the channels and the payload parsing live in the adapter (`moduo_tasks_supabase::live`,
//! NB-3), which turns each Realtime change into a `TasksLiveEvent`. `Store::on_live` lands what
//! comes out (`store.ts` `onLive`, :1483-1510).
//!
//! The trap this file holds: a row that doesn't read as its model is never kept
//! (`row_reads`), whichever backend delivered it.

use jiff::tz::TimeZone;
use moduo_contracts::task_rows as rows;
use serde_json::Value;

use crate::reads::{AccessChange, SyncTable};
use crate::store::LiveChange;

/// A table Realtime carries for Tasks (`LiveTable`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum LiveTable {
    Tasks,
    Buckets,
    Tags,
    TagLinks,
    TaskQueue,
    ProjectStatuses,
    Comments,
    Areas,
    Sections,
    Teams,
    TeamMembers,
    TaskSessions,
    TaskReminders,
    TaskWaiting,
    TaskCompletions,
    AgentSessions,
    Attachments,
}

/// The main channel's tables, in `LIVE_TABLES` order.
pub const LIVE_TABLES: [LiveTable; 14] = [
    LiveTable::Tasks,
    LiveTable::Buckets,
    LiveTable::Tags,
    LiveTable::TagLinks,
    LiveTable::TaskQueue,
    LiveTable::ProjectStatuses,
    LiveTable::Comments,
    LiveTable::Areas,
    LiveTable::Sections,
    LiveTable::Teams,
    LiveTable::TeamMembers,
    LiveTable::TaskSessions,
    LiveTable::TaskReminders,
    LiveTable::TaskWaiting,
];

/// Each on a channel of its own (see the header).
pub const LIVE_SIDE_TABLES: [LiveTable; 3] = [
    LiveTable::TaskCompletions,
    LiveTable::AgentSessions,
    LiveTable::Attachments,
];

const ALL: [LiveTable; 17] = [
    LiveTable::Tasks,
    LiveTable::Buckets,
    LiveTable::Tags,
    LiveTable::TagLinks,
    LiveTable::TaskQueue,
    LiveTable::ProjectStatuses,
    LiveTable::Comments,
    LiveTable::Areas,
    LiveTable::Sections,
    LiveTable::Teams,
    LiveTable::TeamMembers,
    LiveTable::TaskSessions,
    LiveTable::TaskReminders,
    LiveTable::TaskWaiting,
    LiveTable::TaskCompletions,
    LiveTable::AgentSessions,
    LiveTable::Attachments,
];

impl LiveTable {
    /// The Postgres table.
    pub fn name(self) -> &'static str {
        match self {
            Self::Tasks => "tasks",
            Self::Buckets => "buckets",
            Self::Tags => "tags",
            Self::TagLinks => "tag_links",
            Self::TaskQueue => "task_queue",
            Self::ProjectStatuses => "project_statuses",
            Self::Comments => "comments",
            Self::Areas => "areas",
            Self::Sections => "sections",
            Self::Teams => "teams",
            Self::TeamMembers => "team_members",
            Self::TaskSessions => "task_sessions",
            Self::TaskReminders => "task_reminders",
            Self::TaskWaiting => "task_waiting",
            Self::TaskCompletions => "task_completions",
            Self::AgentSessions => "agent_sessions",
            Self::Attachments => "attachments",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        ALL.into_iter().find(|t| t.name() == name)
    }

    /// The store table it lands in (`LIVE_TO_TABLE`, `store.ts` :315-333).
    pub fn sync_table(self) -> SyncTable {
        match self {
            Self::Tasks => SyncTable::Tasks,
            Self::Buckets => SyncTable::Buckets,
            Self::Tags => SyncTable::Tags,
            Self::TagLinks => SyncTable::TagLinks,
            Self::TaskQueue => SyncTable::Queue,
            Self::ProjectStatuses => SyncTable::Statuses,
            Self::Comments => SyncTable::Comments,
            Self::Areas => SyncTable::Areas,
            Self::Sections => SyncTable::Sections,
            Self::Teams => SyncTable::Teams,
            Self::TeamMembers => SyncTable::TeamMembers,
            Self::TaskSessions => SyncTable::Sessions,
            Self::TaskReminders => SyncTable::Reminders,
            Self::TaskWaiting => SyncTable::Waiting,
            Self::TaskCompletions => SyncTable::Completions,
            Self::AgentSessions => SyncTable::AgentSessions,
            Self::Attachments => SyncTable::Attachments,
        }
    }
}

/// Whether the row reads as its table's model: a row that doesn't is never kept.
pub fn row_reads(table: LiveTable, raw: &Value) -> bool {
    match table {
        LiveTable::Tasks => rows::task_row_to_model(raw, &TimeZone::UTC).is_ok(),
        LiveTable::Buckets => rows::bucket_row_to_model(raw).is_ok(),
        LiveTable::Tags => rows::tag_row_to_model(raw).is_ok(),
        LiveTable::TagLinks => rows::tag_link_row_to_model(raw).is_ok(),
        LiveTable::TaskQueue => rows::task_queue_row_to_model(raw).is_ok(),
        LiveTable::ProjectStatuses => rows::project_status_row_to_model(raw).is_ok(),
        // Only comments on tasks are counted.
        LiveTable::Comments => {
            raw["entity_type"] == "task" && rows::comment_mark_row_to_model(raw).is_ok()
        }
        LiveTable::Areas => rows::area_row_to_model(raw).is_ok(),
        LiveTable::Sections => rows::section_row_to_model(raw).is_ok(),
        LiveTable::Teams => rows::team_row_to_model(raw).is_ok(),
        LiveTable::TeamMembers => rows::team_member_row_to_model(raw).is_ok(),
        LiveTable::TaskSessions => rows::task_session_row_to_model(raw).is_ok(),
        LiveTable::TaskReminders => rows::task_reminder_row_to_model(raw).is_ok(),
        LiveTable::TaskWaiting => rows::task_waiting_row_to_model(raw).is_ok(),
        LiveTable::TaskCompletions => rows::task_completion_row_to_model(raw).is_ok(),
        LiveTable::AgentSessions => rows::agent_session_row_to_model(raw).is_ok(),
        // Only finished files on tasks count; an upload in progress (or failed) is skipped.
        LiveTable::Attachments => {
            raw["entity_type"] == "task"
                && raw["status"] == "ready"
                && rows::attachment_mark_row_to_model(raw).is_ok()
        }
    }
}

/// Why the store should read again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ResyncReason {
    /// The socket rejoined or the network came back: changes may have been missed.
    Reconnect,
    /// The window came back into view (the app sends it).
    Return,
}

/// What the store hears (`TasksLiveEvent`).
#[derive(Clone, Debug, PartialEq)]
pub enum TasksLiveEvent {
    Change(LiveTable, LiveChange),
    Resync(ResyncReason),
    /// Who can see a project or a task changed (the grant feed).
    Access(AccessChange),
}
