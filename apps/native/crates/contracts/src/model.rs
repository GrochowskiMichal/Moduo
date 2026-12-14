//! The Tasks domain types (`apps/app/src/features/tasks/model.ts`, `spine/agent-session.ts`,
//! `lib/sync/types.ts`). A field a row from before its migration leaves out is an `Option` whose
//! `None` is "absent"; where TypeScript tells absent from null (`"x" in t`), it is
//! `Option<Option<T>>`: outer `None` absent, `Some(None)` null. Numbers that are whole in the
//! database (minutes, counts, steps) are `i64`; positions stay `f64`.

use serde::{Deserialize, Serialize};

use crate::vocab::{
    AgentSessionState, EnergyLevel, PriorityLevel, ProjectState, TaskReminderKind, TaskStatus,
    TaskStatusCategory, TaskWaitingKind,
};

/// Where an imported task came from (`tasks.imported_from`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportedFrom {
    pub source: String,
    pub key: String,
}

/// A task (`Task`). Not `Clone`: lists share `Arc<Task>` rows, and an edit that needs its own
/// copy says so with [`Task::to_owned_row`].
#[derive(Debug, PartialEq)]
pub struct Task {
    pub id: String,
    pub workspace_id: String,
    pub number: Option<i64>,
    pub creator_id: String,
    pub creator_unknown: bool,
    pub assignee_id: Option<String>,
    pub bucket_id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub description: String,
    /// The due day's local midnight as an ISO instant (what the date readers expect).
    pub due_date: Option<String>,
    /// The due day, YYYY-MM-DD: a calendar day, never through UTC.
    pub due_on: Option<String>,
    pub due_time: Option<String>,
    pub scheduled_at: Option<String>,
    pub duration_minutes: Option<i64>,
    /// TV-D10: absent on a row from before it (the estimate is then `duration_minutes`).
    pub estimate_minutes: Option<Option<i64>>,
    pub section_id: Option<Option<String>>,
    pub team_id: Option<Option<String>>,
    pub imported_from: Option<Option<ImportedFrom>>,
    pub time_spent_seconds: i64,
    /// A `RecurrenceRule`, kept as the server's JSON.
    pub recurrence: Option<serde_json::Value>,
    pub energy_level: Option<EnergyLevel>,
    pub priority: Option<PriorityLevel>,
    pub status: TaskStatus,
    pub status_id: Option<String>,
    pub status_category: Option<TaskStatusCategory>,
    pub completed_at: Option<String>,
    pub completed_by: Option<String>,
    pub committed_for: Option<String>,
    pub commit_order: Option<i64>,
    pub reschedule_count: i64,
    pub position: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

impl Default for Task {
    /// An empty To do task, the base the app's `makeTask` and tests build on.
    fn default() -> Self {
        Task {
            id: String::new(),
            workspace_id: String::new(),
            number: None,
            creator_id: String::new(),
            creator_unknown: false,
            assignee_id: None,
            bucket_id: String::new(),
            parent_id: None,
            title: String::new(),
            description: String::new(),
            due_date: None,
            due_on: None,
            due_time: None,
            scheduled_at: None,
            duration_minutes: None,
            estimate_minutes: None,
            section_id: None,
            team_id: None,
            imported_from: None,
            time_spent_seconds: 0,
            recurrence: None,
            energy_level: None,
            priority: None,
            status: TaskStatus::Todo,
            status_id: None,
            status_category: None,
            completed_at: None,
            completed_by: None,
            committed_for: None,
            commit_order: None,
            reschedule_count: 0,
            position: String::new(),
            created_at: String::new(),
            updated_at: String::new(),
            deleted_at: None,
        }
    }
}

impl Task {
    /// A deep copy of the row: its own strings, to edit before it is shared again. `Task` is not
    /// `Clone` so no list copies rows by accident; share `Arc<Task>` instead.
    pub fn to_owned_row(&self) -> Task {
        Task {
            id: self.id.clone(),
            workspace_id: self.workspace_id.clone(),
            number: self.number,
            creator_id: self.creator_id.clone(),
            creator_unknown: self.creator_unknown,
            assignee_id: self.assignee_id.clone(),
            bucket_id: self.bucket_id.clone(),
            parent_id: self.parent_id.clone(),
            title: self.title.clone(),
            description: self.description.clone(),
            due_date: self.due_date.clone(),
            due_on: self.due_on.clone(),
            due_time: self.due_time.clone(),
            scheduled_at: self.scheduled_at.clone(),
            duration_minutes: self.duration_minutes,
            estimate_minutes: self.estimate_minutes,
            section_id: self.section_id.clone(),
            team_id: self.team_id.clone(),
            imported_from: self.imported_from.clone(),
            time_spent_seconds: self.time_spent_seconds,
            recurrence: self.recurrence.clone(),
            energy_level: self.energy_level,
            priority: self.priority,
            status: self.status,
            status_id: self.status_id.clone(),
            status_category: self.status_category,
            completed_at: self.completed_at.clone(),
            completed_by: self.completed_by.clone(),
            committed_for: self.committed_for.clone(),
            commit_order: self.commit_order,
            reschedule_count: self.reschedule_count,
            position: self.position.clone(),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
            deleted_at: self.deleted_at.clone(),
        }
    }

    /// The estimate in minutes (`estimateOf`): its own column since TV-D10, else (a row from
    /// before it) `duration_minutes`, which held the estimate then.
    pub fn estimate(&self) -> Option<i64> {
        match self.estimate_minutes {
            Some(e) => e,
            None => self.duration_minutes,
        }
    }

    /// The task's category: the stored one, else read from its legacy status (`taskCategoryOf`).
    pub fn category(&self) -> TaskStatusCategory {
        self.status_category
            .unwrap_or_else(|| TaskStatusCategory::of(self.status.as_str(), None))
    }
}

/// A project (`Bucket`). The TV-D10 fields come together, only when the row has `status`.
#[derive(Clone, Debug, PartialEq)]
pub struct Bucket {
    pub id: String,
    pub workspace_id: String,
    pub owner_id: String,
    pub name: String,
    pub is_system: bool,
    pub group: Option<String>,
    pub position: String,
    pub status: Option<ProjectState>,
    pub starts_on: Option<Option<String>>,
    pub target_on: Option<Option<String>>,
    pub lead_id: Option<Option<String>>,
    pub client_contact_id: Option<Option<String>>,
    /// MOD-155: absent before its migration.
    pub client_company_id: Option<Option<String>>,
    pub area_id: Option<Option<String>>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub color: Option<String>,
    pub archived_at: Option<String>,
    /// TV-U16: absent before its migration; an emptied one is "".
    pub description: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Tag {
    pub id: String,
    pub workspace_id: String,
    pub owner_id: String,
    pub name: String,
    pub color: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TagLink {
    pub id: String,
    pub workspace_id: String,
    pub tag_id: String,
    /// An open string (polymorphic entity type).
    pub entity_type: String,
    pub entity_id: String,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ProjectStatus {
    pub id: String,
    pub workspace_id: String,
    /// None: the workspace default set.
    pub project_id: Option<String>,
    pub category: TaskStatusCategory,
    pub name: String,
    pub position: f64,
    pub hidden: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Area {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub color: Option<String>,
    pub position: f64,
    pub shared: bool,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Section {
    pub id: String,
    pub workspace_id: String,
    pub project_id: String,
    pub name: String,
    pub position: f64,
    pub starts_on: Option<String>,
    pub ends_on: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Team {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub mark: String,
    pub color: Option<String>,
    pub default_project_id: Option<String>,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TeamMember {
    pub id: String,
    pub workspace_id: String,
    pub team_id: String,
    pub user_id: String,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TaskCompletion {
    pub id: String,
    pub workspace_id: String,
    pub task_id: String,
    pub user_id: Option<String>,
    pub completed_at: String,
    pub cycle_key: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TaskQueueEntry {
    pub id: String,
    pub workspace_id: String,
    pub user_id: String,
    pub task_id: String,
    pub position: String,
    pub queued_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TaskReminder {
    pub id: String,
    pub workspace_id: String,
    pub task_id: String,
    pub user_id: String,
    pub kind: TaskReminderKind,
    pub at: Option<String>,
    pub fired_at: Option<String>,
    pub suspended_at: Option<String>,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TaskSession {
    pub id: String,
    pub workspace_id: String,
    pub task_id: String,
    pub user_id: Option<String>,
    pub starts_at: String,
    pub ends_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TaskWaitingEntry {
    pub id: String,
    pub workspace_id: String,
    pub task_id: String,
    pub kind: TaskWaitingKind,
    pub reference: Option<String>,
    pub label: Option<String>,
    pub since: String,
    pub created_by: Option<String>,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TaskRelation {
    pub id: String,
    pub workspace_id: String,
    pub blocker_task_id: String,
    pub blocked_task_id: String,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentSessionLink {
    pub url: String,
    pub label: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct AgentSessionLine {
    pub at: String,
    pub state: AgentSessionState,
    pub note: Option<String>,
    pub step: Option<i64>,
    pub steps: Option<i64>,
}

/// One agent session on a task (`spine/agent-session.ts`).
#[derive(Clone, Debug, PartialEq)]
pub struct AgentSession {
    pub id: String,
    pub workspace_id: String,
    pub task_id: String,
    pub user_id: String,
    pub agent: String,
    pub state: AgentSessionState,
    pub note: Option<String>,
    pub step: Option<i64>,
    pub steps: Option<i64>,
    pub links: Vec<AgentSessionLink>,
    /// Newest first.
    pub earlier: Vec<AgentSessionLine>,
    pub summary_at: Option<String>,
    pub summary_posted_at: Option<String>,
    pub started_at: String,
    pub updated_at: String,
    pub stopped_at: Option<String>,
    pub deleted_at: Option<String>,
}

/// What the store's comment counts need (`CommentMark`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CommentMark {
    pub id: String,
    pub task_id: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

/// What the store's attachment counts need (`AttachmentMark`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AttachmentMark {
    pub id: String,
    pub task_id: String,
    pub status: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

/// A collection a read cut at its ceiling (`Truncation`, SCALE-1).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Truncation {
    pub scope: String,
    pub shown: i64,
    pub total: Option<i64>,
}

/// The Tasks read bundle the store holds (`TasksModuleBundle`). The `Option` collections are
/// absent from a database before their migration.
#[derive(Debug, Default, PartialEq)]
pub struct TasksModuleBundle {
    pub buckets: Vec<Bucket>,
    pub tasks: Vec<Task>,
    pub tags: Vec<Tag>,
    pub tag_links: Vec<TagLink>,
    pub task_relations: Vec<TaskRelation>,
    pub statuses: Option<Vec<ProjectStatus>>,
    pub areas: Option<Vec<Area>>,
    pub sections: Option<Vec<Section>>,
    pub teams: Option<Vec<Team>>,
    pub team_members: Option<Vec<TeamMember>>,
    /// Non-empty must be shown.
    pub truncated: Vec<Truncation>,
    pub archived_buckets: Option<Vec<Bucket>>,
    pub archived_tasks: Option<Vec<Task>>,
}
