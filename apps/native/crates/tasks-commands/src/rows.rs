//! The model to the server's row shape (snake_case JSON), for what the store shows at once: a
//! change's overlay and a new task's row.
//!
//! The trap it exists for: the store keeps rows as the server sends them and maps them to the
//! model in its snapshot, so an overlay names columns, never model fields; a column left out of a
//! patch is "not changed", and a nullable one set to nothing is an explicit `null`.

use moduo_contracts::model::{Task, TaskRelation};
use moduo_tasks_core::change::TaskChange;
use serde_json::{json, Map, Value};

fn put<T: Into<Value>>(out: &mut Map<String, Value>, key: &str, v: Option<T>) {
    if let Some(v) = v {
        out.insert(key.into(), v.into());
    }
}

fn put_null<T: Into<Value>>(out: &mut Map<String, Value>, key: &str, v: Option<Option<T>>) {
    if let Some(v) = v {
        out.insert(key.into(), v.map_or(Value::Null, Into::into));
    }
}

/// A change's columns, as an overlay patch shows them.
pub fn change_fields(c: &TaskChange) -> Map<String, Value> {
    let mut out = Map::new();
    put(&mut out, "title", c.title.clone());
    put(&mut out, "description", c.description.clone());
    put(&mut out, "bucket_id", c.bucket_id.clone());
    put_null(&mut out, "parent_id", c.parent_id.clone());
    put_null(&mut out, "assignee_id", c.assignee_id.clone());
    put_null(&mut out, "due_date", c.due_date.clone());
    put_null(&mut out, "due_on", c.due_on.clone());
    put_null(&mut out, "due_time", c.due_time.clone());
    put_null(&mut out, "scheduled_at", c.scheduled_at.clone());
    put_null(&mut out, "duration_minutes", c.duration_minutes);
    put_null(&mut out, "estimate_minutes", c.estimate_minutes);
    put_null(&mut out, "recurrence", c.recurrence.clone());
    put_null(
        &mut out,
        "energy_level",
        c.energy_level.map(|e| e.map(|e| e.as_str())),
    );
    put_null(
        &mut out,
        "priority",
        c.priority.map(|p| p.map(|p| p.as_str())),
    );
    put(&mut out, "status", c.status.map(|s| s.as_str()));
    put_null(&mut out, "status_id", c.status_id.clone());
    put_null(
        &mut out,
        "status_category",
        c.status_category.map(|s| s.map(|s| s.as_str())),
    );
    put_null(&mut out, "committed_for", c.committed_for.clone());
    put_null(&mut out, "commit_order", c.commit_order);
    put(&mut out, "reschedule_count", c.reschedule_count);
    put(&mut out, "position", c.position.clone());
    put_null(&mut out, "section_id", c.section_id.clone());
    put_null(&mut out, "team_id", c.team_id.clone());
    put_null(&mut out, "completed_at", c.completed_at.clone());
    put_null(&mut out, "completed_by", c.completed_by.clone());
    put_null(&mut out, "deleted_at", c.deleted_at.clone());
    put(&mut out, "updated_at", c.updated_at.clone());
    out
}

/// A whole task as the server's row.
pub fn task_to_row(t: &Task) -> Value {
    let mut row = json!({
        "id": t.id, "workspace_id": t.workspace_id, "number": t.number,
        "owner_id": t.creator_id, "assignee_id": t.assignee_id,
        "creator_unknown": t.creator_unknown, "bucket_id": t.bucket_id, "parent_id": t.parent_id,
        "title": t.title, "description": t.description, "due_date": t.due_date,
        "due_on": t.due_on, "due_time": t.due_time, "scheduled_at": t.scheduled_at,
        "duration_minutes": t.duration_minutes, "time_spent_seconds": t.time_spent_seconds,
        "recurrence": t.recurrence, "energy_level": t.energy_level.map(|e| e.as_str()),
        "priority": t.priority.map(|p| p.as_str()), "status": t.status.as_str(),
        "status_id": t.status_id, "status_category": t.status_category.map(|c| c.as_str()),
        "completed_at": t.completed_at, "completed_by": t.completed_by,
        "committed_for": t.committed_for, "commit_order": t.commit_order,
        "reschedule_count": t.reschedule_count, "position": t.position,
        "created_at": t.created_at, "updated_at": t.updated_at, "deleted_at": t.deleted_at,
    });
    if let Some(obj) = row.as_object_mut() {
        if let Some(e) = t.estimate_minutes {
            obj.insert("estimate_minutes".into(), json!(e));
        }
        if let Some(s) = &t.section_id {
            obj.insert("section_id".into(), json!(s));
        }
        if let Some(s) = &t.team_id {
            obj.insert("team_id".into(), json!(s));
        }
    }
    row
}

/// A relation as the server's row.
pub fn relation_to_row(r: &TaskRelation) -> Value {
    json!({
        "id": r.id, "workspace_id": r.workspace_id, "blocker_task_id": r.blocker_task_id,
        "blocked_task_id": r.blocked_task_id, "created_at": r.created_at,
        "updated_at": r.created_at,
    })
}
