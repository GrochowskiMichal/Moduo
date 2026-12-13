//! The rows the op tests build, in the database's snake_case shape: copied from tasks-store's test
//! kit (`crates/tasks-store/tests/it/support/mod.rs`) when the op tests moved here (NB-2).

#![allow(dead_code)]

use serde_json::{json, Value};

pub const WS: &str = "ws-1";
pub const ME: &str = "u-me";
/// An old stamp: past any delta's lookback.
pub const OLD: &str = "2026-10-01T08:00:00.000000+00:00";

pub fn at(minute: u32) -> String {
    format!("2026-10-11T10:{minute:02}:00.000000+00:00")
}

/// \`over\` laid on \`row\`.
pub fn with(mut row: Value, over: Value) -> Value {
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    row
}

pub fn task(id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "number": null, "owner_id": ME, "assignee_id": ME,
        "creator_unknown": false, "bucket_id": "inbox", "parent_id": null, "title": id,
        "description": "", "due_date": null, "due_on": null, "due_time": null,
        "scheduled_at": null, "duration_minutes": null, "time_spent_seconds": 0,
        "recurrence": null, "energy_level": null, "priority": null, "status": "todo",
        "status_id": null, "status_category": "todo", "completed_at": null,
        "completed_by": null, "committed_for": null, "commit_order": null,
        "reschedule_count": 0, "position": id, "created_at": at(0), "updated_at": at(1),
        "deleted_at": null,
    })
}

pub fn project(id: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "owner_id": ME, "name": id, "is_system": false,
        "group_label": null, "position": id, "created_at": at(0), "updated_at": at(1),
        "deleted_at": null,
    })
}

pub fn queue_row(id: &str, task_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "user_id": ME, "task_id": task_id, "position": id,
        "queued_at": updated_at, "updated_at": updated_at,
    })
}

pub fn tag_link(id: &str, entity_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "tag_id": "tag-1", "entity_type": "task",
        "entity_id": entity_id, "created_at": updated_at, "updated_at": updated_at,
    })
}

pub fn relation(id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "blocker_task_id": "a", "blocked_task_id": "b",
        "created_at": updated_at, "updated_at": updated_at,
    })
}
