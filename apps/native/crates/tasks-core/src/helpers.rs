//! The task factory and the bucket pill rule (`helpers.ts` `makeTask`, `showBucketPill`).
//!
//! The trap (HV-15 509-4): a task made with a due date carries its local due day from the start,
//! so every `due_on` reader sees it before the create comes back, offline included.

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::{iso_string, local_day_of};
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatus};

/// What a list groups by (`GroupBy`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum GroupBy {
    None,
    Status,
    Bucket,
    Assignee,
    Priority,
    Date,
    Section,
    Team,
}

impl GroupBy {
    /// The stored key (`GROUP_BYS`; "bucket" is Project).
    pub fn as_str(self) -> &'static str {
        match self {
            GroupBy::None => "none",
            GroupBy::Status => "status",
            GroupBy::Bucket => "bucket",
            GroupBy::Assignee => "assignee",
            GroupBy::Priority => "priority",
            GroupBy::Date => "date",
            GroupBy::Section => "section",
            GroupBy::Team => "team",
        }
    }
}

/// Rail scopes whose rows come from more than one project (`spansProjects`).
pub fn spans_projects(scope: &str) -> bool {
    matches!(scope, "all" | "mine" | "today" | "upcoming" | "wontdo")
}

/// Whether rows show their bucket pill: only where nothing else names the bucket.
pub fn show_bucket_pill(scope: &str, group_by: GroupBy) -> bool {
    spans_projects(scope) && group_by != GroupBy::Bucket
}

/// The fields a new task starts from (`NewTaskFields`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct NewTask {
    pub workspace_id: String,
    pub bucket_id: String,
    pub title: String,
    pub position: String,
    pub parent_id: Option<String>,
    /// None: the creator (stored as "" until the server fills it); Some(None): Unassigned.
    pub assignee_id: Option<Option<String>>,
    pub description: Option<String>,
    pub due_date: Option<String>,
    pub scheduled_at: Option<String>,
    pub recurrence: Option<serde_json::Value>,
    pub energy_level: Option<EnergyLevel>,
    pub priority: Option<PriorityLevel>,
    pub duration_minutes: Option<i64>,
    /// None: left out (the server takes it from `duration_minutes`).
    pub estimate_minutes: Option<Option<i64>>,
}

/// A client-side task (`makeTask`): id and creator empty for the backend, stamped now.
pub fn make_task(fields: NewTask, tz: &TimeZone) -> Task {
    let now = iso_string(Timestamp::now());
    Task {
        workspace_id: fields.workspace_id,
        assignee_id: fields.assignee_id.unwrap_or(Some(String::new())),
        bucket_id: fields.bucket_id,
        parent_id: fields.parent_id,
        title: fields.title,
        description: fields.description.unwrap_or_default(),
        due_on: local_day_of(fields.due_date.as_deref(), tz),
        due_date: fields.due_date,
        scheduled_at: fields.scheduled_at,
        duration_minutes: fields.duration_minutes,
        estimate_minutes: fields.estimate_minutes,
        recurrence: fields.recurrence,
        energy_level: fields.energy_level,
        priority: fields.priority,
        status: TaskStatus::Todo,
        position: fields.position,
        created_at: now.clone(),
        updated_at: now,
        ..Task::default()
    }
}
