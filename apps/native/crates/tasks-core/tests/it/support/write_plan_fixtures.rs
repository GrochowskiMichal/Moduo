//! Fixtures for `tests/it/write_plan.rs` (NT-10), moved out of it so the file stays under the 32 KB
//! ratchet: the context, tasks, statuses and queue rows `write-plan.test.ts` builds its cases on.

#![allow(dead_code)]

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use jiff::Timestamp;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::repeat::recurrence::RecurrenceRule;
use moduo_tasks_core::write_plan::{
    children_by_parent_of, TaskWrite, WritePlan, WritePlanContext, WriteRefusal,
};
use moduo_tasks_core::{Bucket, ProjectStatus, Task, TaskQueueEntry};

pub const ME: &str = "u1";

pub fn now() -> Timestamp {
    "2026-10-20T10:00:00.000Z".parse().expect("an instant")
}

pub fn s(v: &str) -> Option<String> {
    Some(v.to_string())
}

pub fn ss(v: &str) -> Option<Option<String>> {
    Some(Some(v.to_string()))
}

pub fn bucket(id: &str, is_system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: ME.into(),
        name: id.to_uppercase(),
        is_system,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

pub fn status(
    id: &str,
    category: TaskStatusCategory,
    project: Option<&str>,
    position: f64,
) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w1".into(),
        project_id: project.map(Into::into),
        category,
        name: id.into(),
        position,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

pub fn statuses() -> Vec<ProjectStatus> {
    use TaskStatusCategory::*;
    vec![
        status("s-backlog", Backlog, Some("p1"), 1.0),
        status("s-todo", Todo, Some("p1"), 1.0),
        status("s-doing", InProgress, Some("p1"), 1.0),
        status("s-review", InProgress, Some("p1"), 2.0),
        status("s-done", Done, Some("p1"), 1.0),
        status("s-wont", WontDo, Some("p1"), 1.0),
        status("p2-todo", Todo, Some("p2"), 1.0),
        status("p2-done", Done, Some("p2"), 1.0),
        status("d-todo", Todo, None, 1.0),
    ]
}

pub fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        creator_id: ME.into(),
        assignee_id: s(ME),
        status_id: s("s-todo"),
        status_category: Some(TaskStatusCategory::Todo),
        created_at: "2026-10-01T07:00:00.000Z".into(),
        updated_at: "2026-10-01T07:00:00.000Z".into(),
        ..Task::default()
    }
}

pub fn closed(id: &str, status: TaskStatus, category: TaskStatusCategory) -> Task {
    Task {
        status,
        status_category: Some(category),
        ..task(id)
    }
}

pub fn backlog(id: &str) -> Task {
    Task {
        status_category: Some(TaskStatusCategory::Backlog),
        status_id: s("s-backlog"),
        ..task(id)
    }
}

pub fn child(id: &str, parent: &str) -> Task {
    Task {
        parent_id: s(parent),
        ..task(id)
    }
}

pub fn queue_row(task_id: &str, user_id: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("q-{task_id}-{user_id}"),
        workspace_id: "w1".into(),
        user_id: user_id.into(),
        task_id: task_id.into(),
        position: "a0".into(),
        queued_at: String::new(),
        updated_at: String::new(),
    }
}

pub fn ctx_of(live: &[Arc<Task>], queue: &[TaskQueueEntry]) -> WritePlanContext {
    let buckets = [
        bucket("inbox", true),
        bucket("p1", false),
        bucket("p2", false),
    ];
    WritePlanContext {
        user_id: s(ME),
        can_edit: true,
        archived_task_ids: HashSet::new(),
        buckets_by_id: buckets
            .into_iter()
            .map(|b| (b.id.clone(), b))
            .collect::<HashMap<_, _>>(),
        statuses: statuses(),
        subtasks_by_parent: children_by_parent_of(live),
        still_saving: None,
        queue_rows: queue.to_vec(),
        my_queue_entries: queue.iter().filter(|e| e.user_id == ME).cloned().collect(),
        now: now(),
        zone: "Europe/Warsaw".into(),
    }
}

pub fn ctx() -> WritePlanContext {
    ctx_of(&[], &[])
}

pub fn written(plan: WritePlan) -> TaskWrite {
    match plan {
        WritePlan::Write(w) => *w,
        other => panic!("expected a write, got {other:?}"),
    }
}

pub fn change() -> TaskChange {
    TaskChange::default()
}

pub fn set_status(status: TaskStatus) -> TaskChange {
    TaskChange {
        status: Some(status),
        ..change()
    }
}

pub fn set_category(category: TaskStatusCategory, status: Option<TaskStatus>) -> TaskChange {
    TaskChange {
        status_category: Some(Some(category)),
        status,
        ..change()
    }
}

pub fn daily() -> RecurrenceRule {
    RecurrenceRule {
        next_occurrence: s("2026-10-20T07:00:00.000Z"),
        ..RecurrenceRule::new("FREQ=DAILY", Some("2026-10-01T07:00:00.000Z"))
    }
}

pub fn with_rule(t: Task, rule: &RecurrenceRule) -> Task {
    Task {
        recurrence: Some(rule.to_value()),
        ..t
    }
}

pub fn refused(reason: WriteRefusal, project_name: Option<&str>) -> WritePlan {
    WritePlan::Refused {
        reason,
        project_name: project_name.map(Into::into),
    }
}

pub fn family() -> Vec<Arc<Task>> {
    vec![
        task("p"),
        child("c-open", "p"),
        Task {
            parent_id: s("p"),
            ..closed("c-done", TaskStatus::Done, TaskStatusCategory::Done)
        },
        Task {
            parent_id: s("p"),
            ..closed("c-wont", TaskStatus::Archived, TaskStatusCategory::WontDo)
        },
        Task {
            bucket_id: "p2".into(),
            ..child("c-there", "p")
        },
        child("other", "x"),
    ]
    .into_iter()
    .map(Arc::new)
    .collect()
}

pub fn to_p2() -> TaskChange {
    TaskChange {
        bucket_id: s("p2"),
        ..change()
    }
}
