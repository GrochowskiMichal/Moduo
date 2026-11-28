//! NT-2: the Tasks model and the row mapping its statuses and dates go through, ported from
//! `apps/app/src/features/tasks/model.test.ts` (18 cases). Ported here: the four row cases and
//! the model half of "never drifts". Not ported (they test view and command modules that later
//! blocks port, not the model): the sidebar counts, My tasks, the Queue count, Focus suggestions,
//! Upcoming (Calendar Plan and strip), blocking and unfinished work, grouping and filters, drop and
//! Undo (two cases), the four "statuses on the client" cases and "'7 days' counts from when it was
//! finished" (`completed.ts`).

use jiff::tz::TimeZone;
use jiff::Timestamp;
use moduo_contracts::task_rows::{
    due_on_to_local_instant, local_day_of, task_create_op_input, task_patch_to_columns,
    task_patch_to_op_fields, task_row_to_model, TaskFieldPatch,
};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::{is_drifted, Task};
use serde_json::{json, Map, Value};

const ME: &str = "u1";

fn la() -> TimeZone {
    TimeZone::get("America/Los_Angeles").expect("tzdb has Los Angeles")
}

fn now() -> Timestamp {
    "2026-11-10T12:00:00Z".parse().expect("an instant")
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        creator_id: ME.into(),
        assignee_id: Some(ME.into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

/// The server's shape for a backlog task: the legacy column reads "todo".
fn backlog(id: &str) -> Task {
    Task {
        status: TaskStatus::Todo,
        status_category: Some(TaskStatusCategory::Backlog),
        ..task(id)
    }
}

#[test]
fn never_drifts_model_half() {
    let past = Some("2026-11-01T09:00:00Z".to_string());
    assert!(is_drifted(
        &Task {
            scheduled_at: past.clone(),
            ..task("open")
        },
        now()
    ));
    assert!(!is_drifted(
        &Task {
            scheduled_at: past,
            ..backlog("parked")
        },
        now()
    ));
}

fn row() -> Map<String, Value> {
    match json!({
        "id": "t1",
        "workspace_id": "w1",
        "bucket_id": "p1",
        "status": "todo",
        "status_id": "s1",
        "status_category": "backlog",
        "completed_at": null,
        "completed_by": null,
        "due_on": "2026-11-08",
        "due_time": "15:00:00",
        "due_date": "2026-11-08T12:00:00Z",
        "created_at": "2026-10-01T00:00:00Z",
        "updated_at": "2026-10-01T00:00:00Z",
    }) {
        Value::Object(m) => m,
        _ => unreachable!(),
    }
}

#[test]
fn reads_the_category_and_the_due_date_as_this_devices_midnight_of_that_day() {
    let tz = la();
    let t = task_row_to_model(&Value::Object(row()), &tz).expect("a task row");
    assert_eq!(t.status_category, Some(TaskStatusCategory::Backlog));
    assert_eq!(t.status, TaskStatus::Todo);
    assert_eq!(t.due_on.as_deref(), Some("2026-11-08"));
    assert_eq!(t.due_time.as_deref(), Some("15:00:00"));
    assert_eq!(
        local_day_of(t.due_date.as_deref(), &tz).as_deref(),
        Some("2026-11-08")
    );
    assert_eq!(t.due_date, due_on_to_local_instant(Some("2026-11-08"), &tz));
}

#[test]
fn reads_a_row_from_before_tv_d9_from_its_legacy_columns() {
    let tz = la();
    let mut old = row();
    for k in ["status_id", "status_category", "due_on", "due_time"] {
        old.remove(k);
    }
    old.insert("status".into(), json!("archived"));
    old.insert("due_date".into(), json!("2026-11-08T03:00:00Z"));
    let t = task_row_to_model(&Value::Object(old), &tz).expect("an old task row");
    assert_eq!(t.status_category, None);
    assert_eq!(t.due_date.as_deref(), Some("2026-11-08T03:00:00Z"));
    assert_eq!(t.due_on, local_day_of(Some("2026-11-08T03:00:00Z"), &tz));
}

#[test]
fn writes_the_due_date_as_a_date_and_a_status_by_id_or_category() {
    let tz = la();
    let day = due_on_to_local_instant(Some("2026-11-20"), &tz);
    let ops = |p: TaskFieldPatch| Value::Object(task_patch_to_op_fields(&p, &tz));
    assert_eq!(
        ops(TaskFieldPatch {
            due_date: Some(day.clone()),
            ..Default::default()
        }),
        json!({ "due_on": "2026-11-20" })
    );
    assert_eq!(
        ops(TaskFieldPatch {
            due_date: Some(None),
            ..Default::default()
        }),
        json!({ "due_on": null })
    );
    assert_eq!(
        ops(TaskFieldPatch {
            status: Some(TaskStatus::Todo),
            status_category: Some(Some(TaskStatusCategory::Backlog)),
            ..Default::default()
        }),
        json!({ "status": "backlog" })
    );
    // Every other category goes as the legacy word, which a database before
    // TV-D9 takes too.
    assert_eq!(
        ops(TaskFieldPatch {
            status: Some(TaskStatus::Archived),
            status_category: Some(Some(TaskStatusCategory::WontDo)),
            ..Default::default()
        }),
        json!({ "status": "archived" })
    );
    assert_eq!(
        ops(TaskFieldPatch {
            status: Some(TaskStatus::InProgress),
            status_category: Some(Some(TaskStatusCategory::InProgress)),
            status_id: Some(Some("s2".into())),
            ..Default::default()
        }),
        json!({ "status_id": "s2" })
    );
    let n = Task {
        due_date: day,
        ..backlog("n")
    };
    assert_eq!(task_create_op_input(&n, &tz)["status"], json!("backlog"));
    assert_eq!(task_create_op_input(&n, &tz)["due_on"], json!("2026-11-20"));
}

#[test]
fn the_raw_column_write_keeps_only_the_legacy_status() {
    let patch = TaskFieldPatch {
        status_category: Some(Some(TaskStatusCategory::WontDo)),
        status_id: Some(Some("x".into())),
        ..Default::default()
    };
    assert_eq!(
        Value::Object(task_patch_to_columns(&patch, "now")),
        json!({ "status": "archived", "updated_at": "now" })
    );
}
