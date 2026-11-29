//! Patches to the wire (`task-rows.ts` :132-300). A patch tells "not set" from "set to nothing":
//! a field that can be null is `Option<Option<T>>` (`None` not set, `Some(None)` cleared); a field
//! that is never null in the model (title, status, position…) is `Option<T>`.

use jiff::tz::TimeZone;
use serde_json::{json, Map, Value};

use crate::days::local_day_of;
use crate::model::Task;
use crate::vocab::{EnergyLevel, PriorityLevel, TaskStatus, TaskStatusCategory};

/// The fields an edit can change (`TaskFieldPatch`). The id, workspace, creator and timestamps are
/// the server's; the assignee and tracked time change through their own ops.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TaskFieldPatch {
    pub title: Option<String>,
    pub description: Option<String>,
    pub bucket_id: Option<String>,
    pub parent_id: Option<Option<String>>,
    pub due_date: Option<Option<String>>,
    pub due_time: Option<Option<String>>,
    pub scheduled_at: Option<Option<String>>,
    pub duration_minutes: Option<Option<i64>>,
    pub recurrence: Option<Option<Value>>,
    pub energy_level: Option<Option<EnergyLevel>>,
    pub priority: Option<Option<PriorityLevel>>,
    pub status: Option<TaskStatus>,
    pub status_id: Option<Option<String>>,
    pub status_category: Option<Option<TaskStatusCategory>>,
    pub committed_for: Option<Option<String>>,
    pub commit_order: Option<Option<i64>>,
    pub reschedule_count: Option<i64>,
    pub position: Option<String>,
    pub deleted_at: Option<Option<String>>,
    pub section_id: Option<Option<String>>,
    pub team_id: Option<Option<String>>,
    pub estimate_minutes: Option<Option<i64>>,
}

/// Every editable field of a whole task (`editableTaskFields` on a `Task`): the fields a row from
/// before their migration leaves out stay unset.
pub fn editable_task_fields(task: &Task) -> TaskFieldPatch {
    TaskFieldPatch {
        title: Some(task.title.clone()),
        description: Some(task.description.clone()),
        bucket_id: Some(task.bucket_id.clone()),
        parent_id: Some(task.parent_id.clone()),
        due_date: Some(task.due_date.clone()),
        // The mapper always sets these (a value or null), so a re-save sends null and clears.
        due_time: Some(task.due_time.clone()),
        scheduled_at: Some(task.scheduled_at.clone()),
        duration_minutes: Some(task.duration_minutes),
        recurrence: Some(task.recurrence.clone()),
        energy_level: Some(task.energy_level),
        priority: Some(task.priority),
        status: Some(task.status),
        status_id: Some(task.status_id.clone()),
        status_category: Some(task.status_category),
        committed_for: Some(task.committed_for.clone()),
        commit_order: Some(task.commit_order),
        reschedule_count: Some(task.reschedule_count),
        position: Some(task.position.clone()),
        deleted_at: Some(task.deleted_at.clone()),
        section_id: task.section_id.clone(),
        team_id: task.team_id.clone(),
        estimate_minutes: task.estimate_minutes,
    }
}

fn put<T: Into<Value>>(out: &mut Map<String, Value>, column: &str, value: Option<T>) {
    if let Some(v) = value {
        out.insert(column.to_string(), v.into());
    }
}

fn put_nullable<T: Into<Value>>(
    out: &mut Map<String, Value>,
    column: &str,
    value: Option<Option<T>>,
) {
    if let Some(v) = value {
        out.insert(column.to_string(), v.map_or(Value::Null, Into::into));
    }
}

fn word<T>(v: Option<Option<T>>, f: fn(T) -> &'static str) -> Option<Option<&'static str>> {
    v.map(|o| o.map(f))
}

/// The columns every write path sends as they are.
fn shared_columns(p: &TaskFieldPatch, out: &mut Map<String, Value>) {
    put(out, "title", p.title.clone());
    put(out, "description", p.description.clone());
    put(out, "bucket_id", p.bucket_id.clone());
    put_nullable(out, "parent_id", p.parent_id.clone());
    put_nullable(out, "scheduled_at", p.scheduled_at.clone());
    put_nullable(out, "duration_minutes", p.duration_minutes);
    put_nullable(out, "recurrence", p.recurrence.clone());
    put_nullable(
        out,
        "energy_level",
        word(p.energy_level, EnergyLevel::as_str),
    );
    put_nullable(out, "priority", word(p.priority, PriorityLevel::as_str));
    put_nullable(out, "committed_for", p.committed_for.clone());
    put_nullable(out, "commit_order", p.commit_order);
    put(out, "reschedule_count", p.reschedule_count);
    put(out, "position", p.position.clone());
    put_nullable(out, "deleted_at", p.deleted_at.clone());
}

/// The UPDATE payload for a database before TV-D8's ops (`taskPatchToColumns`): the changed
/// columns plus `updated_at`. A category goes as its legacy status; a status id, a due time, a
/// section and a team are dropped; the estimate was `duration_minutes` then.
pub fn task_patch_to_columns(p: &TaskFieldPatch, updated_at: &str) -> Map<String, Value> {
    let mut out = Map::new();
    shared_columns(p, &mut out);
    put_nullable(&mut out, "due_date", p.due_date.clone());
    if p.duration_minutes.is_none() {
        put_nullable(&mut out, "duration_minutes", p.estimate_minutes);
    }
    put(&mut out, "status", p.status.map(TaskStatus::as_str));
    if let Some(category) = p.status_category {
        let legacy = category.unwrap_or(TaskStatusCategory::Todo).legacy_status();
        out.insert("status".into(), json!(legacy.as_str()));
    }
    out.insert("updated_at".into(), json!(updated_at));
    out
}

/// What `tasks_op_update` takes for an edit (`taskPatchToOpFields`): the changed columns only. A
/// due date goes as `due_on`, its day in `tz`; a status goes by id, else by category word (the
/// id wins when both are given), else as the legacy status.
pub fn task_patch_to_op_fields(p: &TaskFieldPatch, tz: &TimeZone) -> Map<String, Value> {
    let mut out = Map::new();
    shared_columns(p, &mut out);
    if let Some(date) = &p.due_date {
        out.insert("due_on".into(), json!(local_day_of(date.as_deref(), tz)));
    }
    put_nullable(&mut out, "due_time", p.due_time.clone());
    put_nullable(&mut out, "status_id", p.status_id.clone());
    put_nullable(&mut out, "section_id", p.section_id.clone());
    put_nullable(&mut out, "team_id", p.team_id.clone());
    put_nullable(&mut out, "estimate_minutes", p.estimate_minutes);
    let has_id = matches!(p.status_id, Some(Some(_)));
    let category = p.status_category.flatten();
    if !has_id && category.is_none() {
        put(&mut out, "status", p.status.map(TaskStatus::as_str));
    }
    if let (false, Some(c)) = (has_id, category) {
        out.insert("status".into(), json!(c.status_word()));
    }
    out
}

/// What `tasks_op_create` takes for a new task (`taskCreateOpInput`). An assignee of "" (not
/// chosen) is left out; the TV-D10 fields go only when set.
pub fn task_create_op_input(task: &Task, tz: &TimeZone) -> Map<String, Value> {
    let due_on = task
        .due_on
        .clone()
        .or_else(|| local_day_of(task.due_date.as_deref(), tz));
    let status = task
        .status_category
        .map_or(task.status.as_str(), |c| c.status_word());
    let mut input = match json!({
        "id": task.id,
        "title": task.title,
        "description": task.description,
        "bucket_id": task.bucket_id,
        "parent_id": task.parent_id,
        "due_on": due_on,
        "scheduled_at": task.scheduled_at,
        "duration_minutes": task.duration_minutes,
        "recurrence": task.recurrence,
        "energy_level": task.energy_level.map(EnergyLevel::as_str),
        "priority": task.priority.map(PriorityLevel::as_str),
        "status": status,
        "position": task.position,
    }) {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    let set = |s: &Option<String>| s.clone().filter(|v| !v.is_empty());
    put(&mut input, "status_id", set(&task.status_id));
    put(&mut input, "due_time", set(&task.due_time));
    if task.assignee_id.as_deref() != Some("") {
        input.insert("assignee_id".into(), json!(task.assignee_id));
    }
    put(
        &mut input,
        "section_id",
        set(&task.section_id.clone().flatten()),
    );
    put(&mut input, "team_id", set(&task.team_id.clone().flatten()));
    put(
        &mut input,
        "estimate_minutes",
        task.estimate_minutes.flatten(),
    );
    if let Some(Some(from)) = &task.imported_from {
        input.insert(
            "imported_from".into(),
            json!({ "source": from.source, "key": from.key }),
        );
    }
    input
}
