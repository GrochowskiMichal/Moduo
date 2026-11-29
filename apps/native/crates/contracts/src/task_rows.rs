//! Server rows to the model and patches to the wire (`apps/app/src/lib/task-rows.ts`). A mapper
//! takes the row as JSON, like the TypeScript `raw: unknown`: the generated row checks its shape
//! (`requireRow`), and the JSON says which columns the row has at all, since a row from before a
//! migration leaves the column out and that is not the same as null.

use jiff::tz::TimeZone;
use serde::de::DeserializeOwned;
use serde_json::Value;

pub use crate::days::{
    day_of, device_zone, due_on_to_local_instant, iso_string, local_day_of, task_due_day,
    with_due_on,
};
use crate::model::*;
use crate::rows::*;
use crate::vocab::{
    AgentSessionState, EnergyLevel, PriorityLevel, ProjectState, TaskReminderKind, TaskStatus,
    TaskStatusCategory, TaskWaitingKind,
};

/// A row that doesn't read as its table's shape (`requireRow`'s throw).
#[derive(Debug)]
pub struct RowError {
    pub what: &'static str,
    pub reason: String,
}

impl std::fmt::Display for RowError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Malformed {} payload: {}", self.what, self.reason)
    }
}

impl std::error::Error for RowError {}

fn require<R: DeserializeOwned>(raw: &Value, what: &'static str) -> Result<R, RowError> {
    R::deserialize(raw).map_err(|e| RowError {
        what,
        reason: e.to_string(),
    })
}

/// The row has the column, null or not (`r.x !== undefined`).
fn has(raw: &Value, column: &str) -> bool {
    raw.get(column).is_some()
}

/// Present: `Some(value)`, the value possibly null; absent: `None`.
fn present<T>(raw: &Value, column: &str, value: Option<T>) -> Option<Option<T>> {
    has(raw, column).then_some(value)
}

fn whole(n: f64) -> i64 {
    n as i64
}

/// `tasks.imported_from` when it has the shape `{source, key}`.
fn imported_from_of(raw: &Value) -> Option<ImportedFrom> {
    let source = raw.get("source")?.as_str()?;
    let key = raw.get("key")?.as_str()?;
    Some(ImportedFrom {
        source: source.into(),
        key: key.into(),
    })
}

/// A task row (`taskRowToModel`). Before TV-D1 there is no `assignee_id`, and `owner_id` was the
/// assignee. Since TV-D9 the due date is `due_on`, read as its local midnight in `tz`; never the
/// day of `due_date` when `due_on` is there.
pub fn task_row_to_model(raw: &Value, tz: &TimeZone) -> Result<Task, RowError> {
    let r: TaskRow = require(raw, "task")?;
    let migrated = has(raw, "assignee_id");
    let due_date = if has(raw, "due_on") {
        due_on_to_local_instant(r.due_on.as_deref(), tz)
    } else {
        r.due_date.clone()
    };
    let due_on = r
        .due_on
        .clone()
        .or_else(|| local_day_of(r.due_date.as_deref(), tz));
    Ok(Task {
        number: r.number.map(whole),
        creator_id: r.owner_id.clone().unwrap_or_default(),
        creator_unknown: if migrated {
            r.creator_unknown.unwrap_or(false)
        } else {
            true
        },
        assignee_id: if migrated { r.assignee_id } else { r.owner_id },
        bucket_id: r.bucket_id,
        parent_id: r.parent_id,
        title: r.title.unwrap_or_default(),
        description: r.description.unwrap_or_default(),
        due_date,
        due_on,
        due_time: r.due_time,
        scheduled_at: r.scheduled_at,
        duration_minutes: r.duration_minutes.map(whole),
        estimate_minutes: present(raw, "estimate_minutes", r.estimate_minutes.map(whole)),
        section_id: present(raw, "section_id", r.section_id),
        team_id: present(raw, "team_id", r.team_id),
        imported_from: present(raw, "imported_from", imported_from_of(&r.imported_from)),
        time_spent_seconds: r.time_spent_seconds.map_or(0, whole),
        recurrence: (!r.recurrence.is_null()).then_some(r.recurrence),
        energy_level: r.energy_level.as_deref().and_then(EnergyLevel::parse),
        priority: r.priority.as_deref().and_then(PriorityLevel::parse),
        // A status this build doesn't know shows as its nearest one (TV-D8).
        status: TaskStatus::normalize(r.status.as_deref().unwrap_or("")),
        status_id: r.status_id,
        status_category: r
            .status_category
            .as_deref()
            .map(TaskStatusCategory::normalize),
        completed_at: r.completed_at,
        completed_by: r.completed_by,
        committed_for: r.committed_for,
        commit_order: r.commit_order.map(whole),
        reschedule_count: r.reschedule_count.map_or(0, whole),
        position: r.position.unwrap_or_default(),
        id: r.id,
        workspace_id: r.workspace_id,
        created_at: r.created_at,
        updated_at: r.updated_at,
        deleted_at: r.deleted_at,
    })
}

pub fn task_completion_row_to_model(raw: &Value) -> Result<TaskCompletion, RowError> {
    let r: TaskCompletionRow = require(raw, "task completion")?;
    Ok(TaskCompletion {
        id: r.id,
        workspace_id: r.workspace_id,
        task_id: r.task_id,
        user_id: r.user_id,
        completed_at: r.completed_at,
        cycle_key: r.cycle_key,
        updated_at: r.updated_at,
        deleted_at: r.deleted_at,
    })
}

pub fn project_status_row_to_model(raw: &Value) -> Result<ProjectStatus, RowError> {
    let r: ProjectStatusRow = require(raw, "project status")?;
    Ok(ProjectStatus {
        id: r.id,
        workspace_id: r.workspace_id,
        project_id: r.project_id,
        category: TaskStatusCategory::normalize(&r.category),
        name: r.name,
        position: r.position.unwrap_or(1.0),
        hidden: r.hidden.unwrap_or(false),
        created_at: r.created_at,
        updated_at: r.updated_at,
    })
}

/// A project row (`bucketRowToModel`): TV-D10's fields only when the row has `status`.
pub fn bucket_row_to_model(raw: &Value) -> Result<Bucket, RowError> {
    let r: BucketRow = require(raw, "bucket")?;
    let d10 = has(raw, "status");
    let when = |v: Option<String>| d10.then_some(v);
    Ok(Bucket {
        id: r.id,
        workspace_id: r.workspace_id,
        owner_id: r.owner_id.unwrap_or_default(),
        name: r.name,
        is_system: r.is_system.unwrap_or(false),
        group: r.group_label,
        position: r.position.unwrap_or_default(),
        status: d10.then(|| ProjectState::normalize(r.status.as_deref().unwrap_or(""))),
        starts_on: when(r.starts_on),
        target_on: when(r.target_on),
        lead_id: when(r.lead_id),
        client_contact_id: when(r.client_contact_id),
        area_id: when(r.area_id),
        client_company_id: present(raw, "client_company_id", r.client_company_id),
        created_at: r.created_at,
        updated_at: r.updated_at,
        deleted_at: r.deleted_at,
        color: r.color,
        archived_at: r.archived_at,
        description: has(raw, "description").then(|| r.description.unwrap_or_default()),
    })
}

pub fn area_row_to_model(raw: &Value) -> Result<Area, RowError> {
    let r: AreaRow = require(raw, "area")?;
    Ok(Area {
        id: r.id,
        workspace_id: r.workspace_id,
        name: r.name,
        color: r.color,
        position: r.position.unwrap_or(1.0),
        shared: r.shared.unwrap_or(false),
        created_by: r.created_by,
        created_at: r.created_at,
        updated_at: r.updated_at,
    })
}

pub fn section_row_to_model(raw: &Value) -> Result<Section, RowError> {
    let r: SectionRow = require(raw, "section")?;
    Ok(Section {
        id: r.id,
        workspace_id: r.workspace_id,
        project_id: r.project_id,
        name: r.name,
        position: r.position.unwrap_or(1.0),
        starts_on: r.starts_on,
        ends_on: r.ends_on,
        created_at: r.created_at,
        updated_at: r.updated_at,
    })
}

pub fn team_row_to_model(raw: &Value) -> Result<Team, RowError> {
    let r: TeamRow = require(raw, "team")?;
    Ok(Team {
        id: r.id,
        workspace_id: r.workspace_id,
        name: r.name,
        mark: r.mark,
        color: r.color,
        default_project_id: r.default_project_id,
        created_by: r.created_by,
        created_at: r.created_at,
        updated_at: r.updated_at,
    })
}

pub fn team_member_row_to_model(raw: &Value) -> Result<TeamMember, RowError> {
    let r: TeamMemberRow = require(raw, "team member")?;
    Ok(TeamMember {
        id: r.id,
        workspace_id: r.workspace_id,
        team_id: r.team_id,
        user_id: r.user_id,
        created_at: r.created_at,
    })
}

pub fn task_session_row_to_model(raw: &Value) -> Result<TaskSession, RowError> {
    let r: TaskSessionRow = require(raw, "work session")?;
    Ok(TaskSession {
        id: r.id,
        workspace_id: r.workspace_id,
        task_id: r.task_id,
        user_id: r.user_id,
        starts_at: r.starts_at,
        ends_at: r.ends_at,
        updated_at: r.updated_at,
    })
}

/// A reminder of a kind this build doesn't know reads as one at its time.
pub fn task_reminder_row_to_model(raw: &Value) -> Result<TaskReminder, RowError> {
    let r: TaskReminderRow = require(raw, "reminder")?;
    Ok(TaskReminder {
        id: r.id,
        workspace_id: r.workspace_id,
        task_id: r.task_id,
        user_id: r.user_id,
        kind: TaskReminderKind::normalize(&r.kind),
        at: r.at,
        fired_at: r.fired_at,
        suspended_at: r.suspended_at,
        updated_at: r.updated_at,
    })
}

/// An entry of a kind this build doesn't know reads as free text.
pub fn task_waiting_row_to_model(raw: &Value) -> Result<TaskWaitingEntry, RowError> {
    let r: TaskWaitingRow = require(raw, "waiting entry")?;
    Ok(TaskWaitingEntry {
        id: r.id,
        workspace_id: r.workspace_id,
        task_id: r.task_id,
        kind: TaskWaitingKind::normalize(&r.kind),
        reference: r.r#ref,
        label: r.label,
        since: r.since,
        created_by: r.created_by,
        updated_at: r.updated_at,
    })
}

fn is_http_url(url: &str) -> bool {
    let lower = url.get(..8).unwrap_or(url).to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

fn str_of(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_string)
}

fn whole_of(v: &Value, key: &str) -> Option<i64> {
    v.get(key).and_then(Value::as_f64).map(whole)
}

/// An agent session (TV-D16): its links and earlier lines read leniently.
pub fn agent_session_row_to_model(raw: &Value) -> Result<AgentSession, RowError> {
    let r: AgentSessionRow = require(raw, "agent session")?;
    let links = r
        .links
        .as_array()
        .map(|ls| {
            ls.iter()
                .filter_map(|l| {
                    let url = l.get("url")?.as_str().filter(|u| is_http_url(u))?;
                    let label = str_of(l, "label").filter(|s| !s.is_empty());
                    Some(AgentSessionLink {
                        url: url.into(),
                        label,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let earlier = r
        .earlier
        .as_array()
        .map(|es| {
            es.iter()
                .filter_map(|e| {
                    let at = e.get("at")?.as_str()?;
                    Some(AgentSessionLine {
                        at: at.into(),
                        state: lax_state(e.get("state")),
                        note: str_of(e, "note"),
                        step: whole_of(e, "step"),
                        steps: whole_of(e, "steps"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(AgentSession {
        id: r.id,
        workspace_id: r.workspace_id,
        task_id: r.task_id,
        user_id: r.user_id,
        agent: r.agent,
        state: AgentSessionState::normalize(&r.state),
        note: r.note,
        step: r.step.map(whole),
        steps: r.steps.map(whole),
        links,
        earlier,
        summary_at: r.summary_at,
        summary_posted_at: r.summary_posted_at,
        started_at: r.started_at,
        updated_at: r.updated_at,
        stopped_at: r.stopped_at,
        deleted_at: r.deleted_at.filter(|s| !s.is_empty()),
    })
}

fn lax_state(v: Option<&Value>) -> AgentSessionState {
    AgentSessionState::normalize(v.and_then(Value::as_str).unwrap_or(""))
}

pub fn tag_row_to_model(raw: &Value) -> Result<Tag, RowError> {
    let r: TagRow = require(raw, "tag")?;
    Ok(Tag {
        id: r.id,
        workspace_id: r.workspace_id,
        owner_id: r.owner_id.unwrap_or_default(),
        name: r.name,
        color: r.color,
        created_at: r.created_at,
        updated_at: r.updated_at,
        deleted_at: r.deleted_at,
    })
}

pub fn tag_link_row_to_model(raw: &Value) -> Result<TagLink, RowError> {
    let r: TagLinkRow = require(raw, "tag link")?;
    Ok(TagLink {
        id: r.id,
        workspace_id: r.workspace_id,
        tag_id: r.tag_id,
        entity_type: r.entity_type,
        entity_id: r.entity_id,
        created_at: r.created_at,
    })
}

pub fn task_relation_row_to_model(raw: &Value) -> Result<TaskRelation, RowError> {
    let r: TaskRelationRow = require(raw, "task relation")?;
    Ok(TaskRelation {
        id: r.id,
        workspace_id: r.workspace_id,
        blocker_task_id: r.blocker_task_id,
        blocked_task_id: r.blocked_task_id,
        created_at: r.created_at,
    })
}

/// A `task_queue` row (TV-D2).
pub fn task_queue_row_to_model(raw: &Value) -> Result<TaskQueueEntry, RowError> {
    let r: TaskQueueRow = require(raw, "task queue entry")?;
    // The contract's `position: z.string().min(1)`: an empty key has no place in the order.
    if r.position.is_empty() {
        return Err(RowError {
            what: "task queue entry",
            reason: "an empty position".into(),
        });
    }
    Ok(TaskQueueEntry {
        id: r.id,
        workspace_id: r.workspace_id,
        user_id: r.user_id,
        task_id: r.task_id,
        position: r.position,
        queued_at: r.queued_at,
        updated_at: r.updated_at,
    })
}

fn mark_ids(raw: &Value, what: &'static str) -> Result<(String, String), RowError> {
    match (str_of(raw, "id"), str_of(raw, "entity_id")) {
        (Some(id), Some(task)) => Ok((id, task)),
        _ => Err(RowError {
            what,
            reason: "no id or entity_id".into(),
        }),
    }
}

/// A comment row → what the store's comment counts need (TV-D11a).
pub fn comment_mark_row_to_model(raw: &Value) -> Result<CommentMark, RowError> {
    let (id, task_id) = mark_ids(raw, "comment")?;
    Ok(CommentMark {
        id,
        task_id,
        updated_at: str_of(raw, "updated_at").unwrap_or_default(),
        deleted_at: str_of(raw, "deleted_at"),
    })
}

/// An attachment row → what the store's attachment counts need (AT-3).
pub fn attachment_mark_row_to_model(raw: &Value) -> Result<AttachmentMark, RowError> {
    let (id, task_id) = mark_ids(raw, "attachment")?;
    Ok(AttachmentMark {
        id,
        task_id,
        status: str_of(raw, "status").unwrap_or_default(),
        updated_at: str_of(raw, "updated_at").unwrap_or_default(),
        deleted_at: str_of(raw, "deleted_at"),
    })
}

pub use crate::patch::*;
