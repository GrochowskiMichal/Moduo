//! NT-10: `plan_task_write`, the one set of rules a single edit, a drop and a selection's change
//! follow, ported one to one from `apps/app/src/features/tasks/write-plan.test.ts` (26 cases):
//! table tests per rule, and the parity a single patch and a one-item bulk write must keep.
//!
//! The trap: a write is decided before anything is sent, so the three paths can't drift apart:
//! refusals (no edit right, deleted, still saving, archived), status mapping, recurrence on
//! completion, the queue following status and subtasks following their parent. TypeScript runs the
//! file in Europe/Warsaw; here the zone is the context's.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use jiff::Timestamp;
use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::derived::TasksSelectors;
use moduo_tasks_core::recurrence::RecurrenceRule;
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::{
    children_by_parent_of, handed_out_of_sight, patch_of_write, plan_task_write, BulkWrite,
    OverlayChange, StatusOp, TaskWrite, WritePlan, WritePlanContext, WriteRefusal,
};
use moduo_tasks_core::{Bucket, ProjectStatus, Task, TaskQueueEntry};

const ME: &str = "u1";

fn now() -> Timestamp {
    "2026-10-20T10:00:00.000Z".parse().expect("an instant")
}

fn s(v: &str) -> Option<String> {
    Some(v.to_string())
}

fn ss(v: &str) -> Option<Option<String>> {
    Some(Some(v.to_string()))
}

fn bucket(id: &str, is_system: bool) -> Bucket {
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

fn status(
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

fn statuses() -> Vec<ProjectStatus> {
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

fn task(id: &str) -> Task {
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

fn closed(id: &str, status: TaskStatus, category: TaskStatusCategory) -> Task {
    Task {
        status,
        status_category: Some(category),
        ..task(id)
    }
}

fn backlog(id: &str) -> Task {
    Task {
        status_category: Some(TaskStatusCategory::Backlog),
        status_id: s("s-backlog"),
        ..task(id)
    }
}

fn child(id: &str, parent: &str) -> Task {
    Task {
        parent_id: s(parent),
        ..task(id)
    }
}

fn queue_row(task_id: &str, user_id: &str) -> TaskQueueEntry {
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

fn ctx_of(live: &[Task], queue: &[TaskQueueEntry]) -> WritePlanContext {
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

fn ctx() -> WritePlanContext {
    ctx_of(&[], &[])
}

fn written(plan: WritePlan) -> TaskWrite {
    match plan {
        WritePlan::Write(w) => *w,
        other => panic!("expected a write, got {other:?}"),
    }
}

fn change() -> TaskChange {
    TaskChange::default()
}

fn set_status(status: TaskStatus) -> TaskChange {
    TaskChange {
        status: Some(status),
        ..change()
    }
}

fn set_category(category: TaskStatusCategory, status: Option<TaskStatus>) -> TaskChange {
    TaskChange {
        status_category: Some(Some(category)),
        status,
        ..change()
    }
}

fn daily() -> RecurrenceRule {
    RecurrenceRule {
        next_occurrence: s("2026-10-20T07:00:00.000Z"),
        ..RecurrenceRule::new("FREQ=DAILY", Some("2026-10-01T07:00:00.000Z"))
    }
}

fn with_rule(t: Task, rule: &RecurrenceRule) -> Task {
    Task {
        recurrence: Some(rule.to_value()),
        ..t
    }
}

fn refused(reason: WriteRefusal, project_name: Option<&str>) -> WritePlan {
    WritePlan::Refused {
        reason,
        project_name: project_name.map(Into::into),
    }
}

// planTaskWrite: refusals

type Tweak = Box<dyn Fn(&mut WritePlanContext)>;

#[test]
fn refusals() {
    let done = set_status(TaskStatus::Done);
    let cases: Vec<(&str, Task, Tweak, WritePlan)> = vec![
        (
            "without edit access",
            task("t1"),
            Box::new(|c| c.can_edit = false),
            refused(WriteRefusal::NoEdit, None),
        ),
        (
            "a deleted task",
            Task {
                deleted_at: s("2026-10-19T00:00:00.000Z"),
                ..task("t1")
            },
            Box::new(|_| {}),
            refused(WriteRefusal::Deleted, None),
        ),
        (
            "a task still saving",
            task("tmp-1"),
            Box::new(|_| {}),
            refused(WriteRefusal::StillSaving, None),
        ),
        (
            "a task of an archived project, naming it",
            task("t1"),
            Box::new(|c| {
                c.archived_task_ids.insert("t1".into());
            }),
            refused(WriteRefusal::Archived, Some("P1")),
        ),
        (
            "no edit access before anything else",
            task("tmp-1"),
            Box::new(|c| {
                c.can_edit = false;
                c.archived_task_ids.insert("tmp-1".into());
            }),
            refused(WriteRefusal::NoEdit, None),
        ),
    ];
    for (name, before, tweak, plan) in cases {
        let mut c = ctx();
        tweak(&mut c);
        assert_eq!(plan_task_write(&before, &done, &c), plan, "{name}");
    }
}

// planTaskWrite: nothing to send

#[test]
fn nothing_to_send() {
    let before = Task {
        scheduled_at: s("2026-10-21T08:00:00.000Z"),
        ..task("t1")
    };
    let at = |v: &str| TaskChange {
        scheduled_at: ss(v),
        ..change()
    };
    let cases: Vec<(&str, TaskChange, bool)> = vec![
        ("an empty patch", change(), false),
        (
            "only fields an edit can't send",
            TaskChange {
                completed_at: ss("2026-10-20T09:00:00.000Z"),
                ..change()
            },
            false,
        ),
        (
            "the scheduled time it already has",
            at("2026-10-21T08:00:00.000Z"),
            false,
        ),
        (
            "the same instant written another way",
            at("2026-10-21T08:00:00+00:00"),
            false,
        ),
        ("a new scheduled time", at("2026-10-22T08:00:00.000Z"), true),
        (
            "a title",
            TaskChange {
                title: s("x"),
                ..change()
            },
            true,
        ),
    ];
    for (name, patch, writes) in cases {
        let plan = plan_task_write(&before, &patch, &ctx());
        if writes {
            assert!(matches!(plan, WritePlan::Write(_)), "{name}: {plan:?}");
        } else {
            assert_eq!(plan, WritePlan::Noop, "{name}");
        }
    }
}

// planTaskWrite: status mapping (TV-D9)

#[test]
fn status_mapping() {
    use TaskStatusCategory as C;
    struct Case {
        name: &'static str,
        before: Option<Task>,
        patch: TaskChange,
        shown: (TaskStatus, C, &'static str),
        bucket: Option<&'static str>,
        op: &'static str,
        sent_status_id: Option<&'static str>,
    }
    let cases = vec![
        Case {
            name: "the checkbox's done shows the project's Done",
            before: None,
            patch: set_status(TaskStatus::Done),
            shown: (TaskStatus::Done, C::Done, "s-done"),
            bucket: None,
            op: "done",
            sent_status_id: None,
        },
        Case {
            name: "Won't do by its legacy word",
            before: None,
            patch: set_status(TaskStatus::Archived),
            shown: (TaskStatus::Archived, C::WontDo, "s-wont"),
            bucket: None,
            op: "archived",
            sent_status_id: None,
        },
        Case {
            name: "Backlog by category: legacy todo, sent as backlog",
            before: None,
            patch: set_category(C::Backlog, Some(TaskStatus::Todo)),
            shown: (TaskStatus::Todo, C::Backlog, "s-backlog"),
            bucket: None,
            op: "backlog",
            sent_status_id: None,
        },
        Case {
            name: "a named status is taken as it is, and sent by id",
            before: None,
            patch: TaskChange {
                status_id: ss("s-review"),
                ..change()
            },
            shown: (TaskStatus::InProgress, C::InProgress, "s-review"),
            bucket: None,
            op: "s-review",
            sent_status_id: Some("s-review"),
        },
        Case {
            name: "a category the task is already in keeps its own status",
            before: Some(Task {
                status: TaskStatus::InProgress,
                status_category: Some(C::InProgress),
                status_id: s("s-review"),
                ..task("t1")
            }),
            patch: set_category(C::InProgress, Some(TaskStatus::InProgress)),
            shown: (TaskStatus::InProgress, C::InProgress, "s-review"),
            bucket: None,
            op: "in_progress",
            sent_status_id: None,
        },
        Case {
            name: "a named status unknown to the set keeps the category it came with",
            before: None,
            patch: TaskChange {
                status_id: ss("s-gone"),
                ..set_category(C::Done, Some(TaskStatus::Done))
            },
            shown: (TaskStatus::Done, C::Done, "s-gone"),
            bucket: None,
            op: "s-gone",
            sent_status_id: Some("s-gone"),
        },
        Case {
            name: "moved and finished: the status of the project it ends in",
            before: None,
            patch: TaskChange {
                bucket_id: s("p2"),
                ..set_status(TaskStatus::Done)
            },
            shown: (TaskStatus::Done, C::Done, "p2-done"),
            bucket: Some("p2"),
            op: "done",
            sent_status_id: None,
        },
    ];
    for c in cases {
        let before = c.before.unwrap_or_else(|| task("t1"));
        let plan = written(plan_task_write(&before, &c.patch, &ctx()));
        let name = c.name;
        assert_eq!(plan.shown.status, Some(c.shown.0), "{name}");
        assert_eq!(plan.shown.status_category, Some(Some(c.shown.1)), "{name}");
        assert_eq!(plan.shown.status_id, ss(c.shown.2), "{name}");
        if let Some(b) = c.bucket {
            assert_eq!(plan.shown.bucket_id, s(b), "{name}");
        }
        assert_eq!(
            plan.status.as_ref().map(|op| op.status.as_str()),
            Some(c.op),
            "{name}"
        );
        // The id picked by category only shows; a named one is sent.
        assert_eq!(
            plan.columns.status_id,
            c.sent_status_id.map(|id| Some(id.to_string())),
            "{name}"
        );
        assert_eq!(
            plan.columns.status_category,
            Some(Some(c.shown.1)),
            "{name}"
        );
        // The status goes by its own op, never in the field-level part.
        assert_eq!(plan.fields.status, None, "{name}");
        assert_eq!(plan.fields.status_category, None, "{name}");
        assert_eq!(plan.fields.status_id, None, "{name}");
    }
}

#[test]
fn rescheduling_a_backlog_task_to_the_time_it_has_shows_no_move_to_todo() {
    let before = Task {
        scheduled_at: s("2026-10-21T08:00:00.000Z"),
        ..backlog("b1")
    };
    let patch = TaskChange {
        scheduled_at: ss("2026-10-21T08:00:00+00:00"),
        title: s("x"),
        ..change()
    };
    let plan = written(plan_task_write(&before, &patch, &ctx()));
    assert_eq!(plan.shown.status_category, None);
}

fn named() -> Vec<ProjectStatus> {
    let mut list = statuses();
    list.push(ProjectStatus {
        name: " S-REVIEW ".into(),
        ..status("p2-review", TaskStatusCategory::InProgress, Some("p2"), 1.0)
    });
    list.push(status(
        "p2-doing",
        TaskStatusCategory::InProgress,
        Some("p2"),
        0.0,
    ));
    list
}

fn reviewing() -> Task {
    Task {
        status: TaskStatus::InProgress,
        status_category: Some(TaskStatusCategory::InProgress),
        status_id: s("s-review"),
        ..task("t1")
    }
}

#[test]
fn into_another_project_as_the_server_picks() {
    let to_p2 = TaskChange {
        bucket_id: s("p2"),
        ..change()
    };
    let mut first_only = statuses();
    first_only.push(status(
        "p2-doing",
        TaskStatusCategory::InProgress,
        Some("p2"),
        1.0,
    ));
    let cases: Vec<(&str, TaskChange, Vec<ProjectStatus>, &str)> = vec![
        (
            "a status of the same name there",
            to_p2.clone(),
            named(),
            "p2-review",
        ),
        (
            "else the category's first there",
            to_p2.clone(),
            first_only,
            "p2-doing",
        ),
        (
            "with the category it already has, the same",
            TaskChange {
                bucket_id: s("p2"),
                ..set_category(TaskStatusCategory::InProgress, Some(TaskStatus::InProgress))
            },
            named(),
            "p2-review",
        ),
        (
            "a project whose statuses I can't read keeps its own",
            to_p2,
            statuses()
                .into_iter()
                .filter(|s| s.project_id.as_deref() != Some("p2"))
                .collect(),
            "s-review",
        ),
    ];
    for (name, patch, list, id) in cases {
        let c = WritePlanContext {
            statuses: list,
            ..ctx()
        };
        let plan = written(plan_task_write(&reviewing(), &patch, &c));
        // The row as it shows.
        let row = plan.shown.apply_to(&reviewing());
        assert_eq!(row.status_id, s(id), "{name}");
        assert_eq!(
            row.status_category,
            Some(TaskStatusCategory::InProgress),
            "{name}"
        );
        // Shown only: the server picks it itself.
        assert_eq!(plan.columns.status_id, None, "{name}");
    }
}

#[test]
fn a_move_without_a_status_change_sends_no_status() {
    let c = WritePlanContext {
        statuses: named(),
        ..ctx()
    };
    let patch = TaskChange {
        bucket_id: s("p2"),
        ..change()
    };
    let plan = written(plan_task_write(&reviewing(), &patch, &c));
    assert_eq!(plan.status, None);
    assert_eq!(
        plan.columns,
        TaskFieldPatch {
            bucket_id: s("p2"),
            ..TaskFieldPatch::default()
        }
    );
}

#[test]
fn the_place_and_the_rule_ride_with_the_status_op() {
    let patch = TaskChange {
        position: s("b0"),
        ..set_status(TaskStatus::Done)
    };
    let plan = written(plan_task_write(&task("t1"), &patch, &ctx()));
    assert_eq!(
        plan.status,
        Some(StatusOp {
            category: TaskStatusCategory::Done,
            status: "done".into(),
            recurrence: None,
            position: s("b0"),
        })
    );
    assert_eq!(plan.fields, TaskFieldPatch::default());
    assert_eq!(plan.columns.position, s("b0"));
    assert_eq!(plan.columns.status, Some(TaskStatus::Done));
}

#[test]
fn without_a_status_the_place_is_a_field() {
    let patch = TaskChange {
        position: s("b0"),
        ..change()
    };
    let plan = written(plan_task_write(&task("t1"), &patch, &ctx()));
    assert_eq!(plan.status, None);
    assert_eq!(
        plan.fields,
        TaskFieldPatch {
            position: s("b0"),
            ..TaskFieldPatch::default()
        }
    );
}

// planTaskWrite: advance-on-done (spec §5d)

#[test]
fn a_check_off_advances_the_repeats_pointer_past_today_and_says_when() {
    let plan = written(plan_task_write(
        &with_rule(task("t1"), &daily()),
        &set_status(TaskStatus::Done),
        &ctx(),
    ));
    let advanced = plan.advanced_recurrence.clone().expect("advanced");
    assert_eq!(advanced.next_occurrence, s("2026-10-21T07:00:00.000Z"));
    assert_eq!(
        plan.status.as_ref().and_then(|op| op.recurrence.clone()),
        Some(Some(advanced.to_value()))
    );
    assert_eq!(plan.shown.recurrence, Some(Some(advanced.to_value())));
    assert_eq!(
        plan.follow_ups.next_occurrence,
        s("2026-10-21T07:00:00.000Z")
    );
    // The rule rides the status op, not the field-level part.
    assert_eq!(plan.fields.recurrence, None);
}

#[test]
fn a_rule_the_change_carries_itself_isnt_advanced() {
    let own = RecurrenceRule {
        next_occurrence: s("2026-11-01T07:00:00.000Z"),
        ..daily()
    };
    let patch = TaskChange {
        recurrence: Some(Some(own.to_value())),
        ..set_status(TaskStatus::Done)
    };
    let plan = written(plan_task_write(
        &with_rule(task("t1"), &daily()),
        &patch,
        &ctx(),
    ));
    assert_eq!(plan.advanced_recurrence, None);
    assert_eq!(
        plan.status.and_then(|op| op.recurrence),
        Some(Some(own.to_value()))
    );
    assert_eq!(plan.follow_ups.next_occurrence, None);
}

#[test]
fn counting_from_completion_leaves_the_next_date_to_the_server() {
    let rule = RecurrenceRule {
        mode: s("after_completion"),
        ..daily()
    };
    let plan = written(plan_task_write(
        &with_rule(task("t1"), &rule),
        &set_status(TaskStatus::Done),
        &ctx(),
    ));
    let cleared = RecurrenceRule {
        next_occurrence: None,
        ..rule
    };
    assert_eq!(
        plan.status.and_then(|op| op.recurrence),
        Some(Some(cleared.to_value()))
    );
    assert_eq!(plan.follow_ups.next_occurrence, None);
}

#[test]
fn a_task_without_a_repeat_carries_no_rule() {
    let plan = written(plan_task_write(
        &task("t1"),
        &set_status(TaskStatus::Done),
        &ctx(),
    ));
    assert_eq!(plan.status.expect("a status op").recurrence, None);
    assert_eq!(plan.shown.recurrence, None);
}

#[test]
fn without_a_status_a_rule_is_a_field() {
    let patch = TaskChange {
        recurrence: Some(Some(daily().to_value())),
        ..change()
    };
    let plan = written(plan_task_write(&task("t1"), &patch, &ctx()));
    assert_eq!(
        plan.fields,
        TaskFieldPatch {
            recurrence: Some(Some(daily().to_value())),
            ..TaskFieldPatch::default()
        }
    );
}

// planTaskWrite: queue follow (TV-D2, TV-D9)

#[test]
fn queue_follow() {
    let rows = [
        queue_row("t1", ME),
        queue_row("t1", "u2"),
        queue_row("t9", ME),
    ];
    let leaves = vec!["q-t1-u1", "q-t1-u2"];
    let none: Vec<&str> = Vec::new();
    let cases: Vec<(&str, TaskChange, Vec<&str>, bool, bool)> = vec![
        (
            "done leaves every queue; mine stays on show",
            set_status(TaskStatus::Done),
            leaves.clone(),
            true,
            false,
        ),
        (
            "Won't do leaves every queue",
            set_status(TaskStatus::Archived),
            leaves.clone(),
            false,
            false,
        ),
        (
            "Backlog leaves every queue",
            set_category(TaskStatusCategory::Backlog, None),
            leaves,
            false,
            false,
        ),
        (
            "reopening drops the one kept on show",
            set_status(TaskStatus::Todo),
            none.clone(),
            false,
            true,
        ),
        (
            "in progress stays queued",
            set_status(TaskStatus::InProgress),
            none.clone(),
            false,
            true,
        ),
        (
            "an edit without a status leaves the queues alone",
            TaskChange {
                title: s("x"),
                ..change()
            },
            none,
            false,
            false,
        ),
    ];
    for (name, patch, leaves, keep, unkeep) in cases {
        let plan = written(plan_task_write(&task("t1"), &patch, &ctx_of(&[], &rows)));
        assert_eq!(plan.queue.row_ids, leaves, "{name}");
        assert_eq!(
            plan.queue.keep.as_ref().map(|e| e.id.as_str()),
            keep.then_some("q-t1-u1"),
            "{name}"
        );
        assert_eq!(plan.queue.unkeep, unkeep, "{name}");
        // The same write takes them out of the queues shown.
        let removed: Vec<&str> = plan
            .overlay
            .iter()
            .filter_map(|ch| match ch {
                OverlayChange::QueueRemove { id } => Some(id.as_str()),
                OverlayChange::TaskPatch { .. } => None,
            })
            .collect();
        assert_eq!(removed, leaves, "{name}");
        assert_eq!(plan.alongside, plan.overlay[1..].to_vec(), "{name}");
    }
}

// planTaskWrite: subtasks follow a move (TV-P0, TV-D8)

fn family() -> Vec<Task> {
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
}

fn to_p2() -> TaskChange {
    TaskChange {
        bucket_id: s("p2"),
        ..change()
    }
}

#[test]
fn moving_a_parent_shows_its_subtasks_there_too_done_and_wont_do_ones_as_well() {
    let plan = written(plan_task_write(
        &task("p"),
        &to_p2(),
        &ctx_of(&family(), &[]),
    ));
    assert!(plan.moving);
    // Not one already there.
    assert_eq!(plan.moved_child_ids, ["c-open", "c-done", "c-wont"]);
    let expected: Vec<OverlayChange> = ["c-open", "c-done", "c-wont"]
        .iter()
        .map(|id| OverlayChange::TaskPatch {
            id: id.to_string(),
            fields: to_p2(),
        })
        .collect();
    assert_eq!(plan.overlay[1..].to_vec(), expected);
    assert_eq!(
        plan.fields,
        TaskFieldPatch {
            bucket_id: s("p2"),
            ..TaskFieldPatch::default()
        }
    );
}

#[test]
fn a_subtask_still_saving_holds_the_move() {
    let mut saving = family();
    saving.push(child("tmp-c", "p"));
    assert_eq!(
        plan_task_write(&task("p"), &to_p2(), &ctx_of(&saving, &[])),
        refused(WriteRefusal::StillSaving, None)
    );
    // A queued capture under a real id, as the commands' `stillSaving` says.
    let queued = WritePlanContext {
        still_saving: Some(Box::new(|id: &str| id == "c-open")),
        ..ctx_of(&family(), &[])
    };
    assert!(matches!(
        plan_task_write(&task("p"), &to_p2(), &queued),
        WritePlan::Refused { .. }
    ));
    // An edit that doesn't move it isn't held.
    let title = TaskChange {
        title: s("x"),
        ..change()
    };
    assert!(matches!(
        plan_task_write(&task("p"), &title, &ctx_of(&saving, &[])),
        WritePlan::Write(_)
    ));
}

#[test]
fn an_edit_that_stays_in_the_project_takes_nothing_along() {
    let patch = TaskChange {
        bucket_id: s("p1"),
        title: s("x"),
        ..change()
    };
    let plan = written(plan_task_write(&task("p"), &patch, &ctx_of(&family(), &[])));
    assert!(!plan.moving);
    assert!(plan.moved_child_ids.is_empty());
}

#[test]
fn the_lists_subtasks_leave_wont_do_out_a_move_doesnt() {
    let live = family();
    let selectors = TasksSelectors::default();
    let lists = selectors.subtasks_by_parent_of(&Arc::new(live.clone()));
    let list_ids: Vec<&str> = lists["p"].iter().map(|t| t.id.as_str()).collect();
    assert!(!list_ids.contains(&"c-wont"));
    let children = children_by_parent_of(&live);
    assert!(children["p"].iter().any(|t| t.id == "c-wont"));
    // TypeScript caches on the array's identity (`toBe`); a plain function gives equal maps.
    assert_eq!(children_by_parent_of(&live), children);
}

// planTaskWrite: due date and its day (TV-D9)

#[test]
fn a_due_date_at_warsaw_midnight_shows_warsaws_day_not_the_utc_one() {
    let due = "2026-10-19T22:00:00.000Z";
    let patch = TaskChange {
        due_date: ss(due),
        ..change()
    };
    let plan = written(plan_task_write(&task("t1"), &patch, &ctx()));
    assert_eq!(plan.shown.due_date, ss(due));
    assert_eq!(plan.shown.due_on, ss("2026-10-20"));
    // The day is the server's to derive: only the date is sent.
    assert_eq!(
        plan.fields,
        TaskFieldPatch {
            due_date: ss(due),
            ..TaskFieldPatch::default()
        }
    );
    match &plan.overlay[0] {
        OverlayChange::TaskPatch { id, fields } => {
            assert_eq!(id, "t1");
            assert_eq!(fields.due_date, ss(due));
            assert_eq!(fields.due_on, ss("2026-10-20"));
        }
        other => panic!("expected the task's patch, got {other:?}"),
    }
}

#[test]
fn clearing_the_date_clears_the_day() {
    let before = Task {
        due_date: s("x"),
        due_on: s("2026-10-20"),
        ..task("t1")
    };
    let patch = TaskChange {
        due_date: Some(None),
        ..change()
    };
    let plan = written(plan_task_write(&before, &patch, &ctx()));
    assert_eq!(plan.shown.due_date, Some(None));
    assert_eq!(plan.shown.due_on, Some(None));
}

#[test]
fn a_repeats_occurrence_shows_its_day_and_that_days_local_midnight_and_sends_neither_field() {
    let patch = TaskChange {
        occurrence_on: s("2026-10-20"),
        ..change()
    };
    let plan = written(plan_task_write(
        &with_rule(task("t1"), &daily()),
        &patch,
        &ctx(),
    ));
    assert_eq!(plan.occurrence_on, s("2026-10-20"));
    assert_eq!(plan.shown.due_on, ss("2026-10-20"));
    assert_eq!(plan.shown.due_date, ss("2026-10-19T22:00:00.000Z"));
    assert_eq!(plan.shown.occurrence_on, None);
    assert_eq!(plan.fields, TaskFieldPatch::default());
    assert_eq!(plan.columns, TaskFieldPatch::default());
}

// planTaskWrite: follow-ups

#[test]
fn follow_ups() {
    #[derive(Debug)]
    enum Expect {
        MoveToTodo(bool),
        RestoreReminders(bool),
        FinishOpenSubtasks(bool),
    }
    let assign = |id: &str| TaskChange {
        assignee_id: ss(id),
        ..change()
    };
    let wont = || closed("w", TaskStatus::Archived, TaskStatusCategory::WontDo);
    let cases: Vec<(&str, Task, TaskChange, Expect)> = vec![
        (
            "assigning a backlog task offers Move to To do",
            backlog("b1"),
            assign("u2"),
            Expect::MoveToTodo(true),
        ),
        (
            "so does giving it a due date",
            backlog("b1"),
            TaskChange {
                due_date: ss("2026-11-20T00:00:00.000Z"),
                ..change()
            },
            Expect::MoveToTodo(true),
        ),
        (
            "not when the change sets the status itself",
            backlog("b1"),
            TaskChange {
                status: Some(TaskStatus::Todo),
                ..assign("u2")
            },
            Expect::MoveToTodo(false),
        ),
        (
            "not for an open task",
            task("t1"),
            assign("u2"),
            Expect::MoveToTodo(false),
        ),
        (
            "not when it keeps its assignee",
            backlog("b1"),
            assign(ME),
            Expect::MoveToTodo(false),
        ),
        (
            "out of Won't do into To do: the paused reminders",
            wont(),
            set_status(TaskStatus::Todo),
            Expect::RestoreReminders(true),
        ),
        (
            "out of Backlog into In progress too",
            backlog("b1"),
            set_status(TaskStatus::InProgress),
            Expect::RestoreReminders(true),
        ),
        (
            "not out of To do",
            task("t1"),
            set_status(TaskStatus::InProgress),
            Expect::RestoreReminders(false),
        ),
        (
            "into Done from an open status finishes the open subtasks",
            task("t1"),
            set_status(TaskStatus::Done),
            Expect::FinishOpenSubtasks(true),
        ),
        (
            "not from Won't do",
            wont(),
            set_status(TaskStatus::Done),
            Expect::FinishOpenSubtasks(false),
        ),
    ];
    for (name, before, patch, expected) in cases {
        let follow = written(plan_task_write(&before, &patch, &ctx())).follow_ups;
        match expected {
            Expect::MoveToTodo(v) => assert_eq!(follow.move_to_todo, v, "{name}"),
            Expect::RestoreReminders(v) => assert_eq!(follow.restore_reminders, v, "{name}"),
            Expect::FinishOpenSubtasks(v) => assert_eq!(follow.finish_open_subtasks, v, "{name}"),
        }
    }
}

#[test]
fn scheduling_a_backlog_task_shows_it_in_todo_at_once_and_doesnt_offer_the_move() {
    let patch = TaskChange {
        scheduled_at: ss("2026-11-12T09:00:00.000Z"),
        assignee_id: ss("u2"),
        ..change()
    };
    let plan = written(plan_task_write(&backlog("b1"), &patch, &ctx()));
    assert_eq!(
        plan.shown.status_category,
        Some(Some(TaskStatusCategory::Todo))
    );
    assert_eq!(plan.shown.status_id, ss("s-todo"));
    // The server moves it: no status op, nothing of it sent.
    assert_eq!(plan.status, None);
    assert_eq!(
        plan.columns,
        TaskFieldPatch {
            scheduled_at: ss("2026-11-12T09:00:00.000Z"),
            ..TaskFieldPatch::default()
        }
    );
    assert!(!plan.follow_ups.move_to_todo);
}

// handedOutOfSight (TV-D13)

fn handed_before() -> Task {
    Task {
        bucket_id: "inbox".into(),
        creator_id: "u2".into(),
        assignee_id: s("u2"),
        ..task("t1")
    }
}

fn handed_ctx() -> WritePlanContext {
    let live = vec![
        handed_before(),
        Task {
            bucket_id: "inbox".into(),
            ..child("s1", "t1")
        },
        Task {
            bucket_id: "p1".into(),
            ..child("s2", "t1")
        },
    ];
    ctx_of(&live, &[])
}

#[test]
fn someone_elses_task_handed_into_an_inbox_i_cant_see_goes_with_its_steps_there() {
    let before = handed_before();
    let saved = Task {
        bucket_id: "their-inbox".into(),
        assignee_id: s("u3"),
        ..before.clone()
    };
    assert_eq!(
        handed_out_of_sight(&saved, &before, &handed_ctx()),
        ["t1", "s1"]
    );
}

#[test]
fn one_that_stays_lands_where_i_can_see_or_is_mine_stays() {
    let before = handed_before();
    let c = handed_ctx();
    let stays = Task {
        assignee_id: s("u3"),
        ..before.clone()
    };
    assert!(handed_out_of_sight(&stays, &before, &c).is_empty());
    let seen = Task {
        bucket_id: "p2".into(),
        assignee_id: s("u3"),
        ..before.clone()
    };
    assert!(handed_out_of_sight(&seen, &before, &c).is_empty());
    let mine = Task {
        bucket_id: "their-inbox".into(),
        assignee_id: s(ME),
        ..before.clone()
    };
    assert!(handed_out_of_sight(&mine, &before, &c).is_empty());
}

// parity: one task's change plans the same, single or bulk

#[test]
fn parity_one_tasks_change_plans_the_same_single_or_bulk() {
    let live = vec![with_rule(task("t1"), &daily()), child("c1", "t1")];
    let rows = [queue_row("t1", ME), queue_row("t1", "u2")];
    let t1 = live[0].clone();
    let bulk = |task_id: &str| BulkWrite {
        task_id: task_id.into(),
        ..BulkWrite::default()
    };
    let cases: Vec<(&str, Task, TaskChange, BulkWrite)> = vec![
        (
            "a check-off",
            t1.clone(),
            set_status(TaskStatus::Done),
            BulkWrite {
                status: Some(StatusKey::Done),
                ..bulk("t1")
            },
        ),
        (
            "Won't do",
            t1.clone(),
            set_status(TaskStatus::Archived),
            BulkWrite {
                status: Some(StatusKey::Archived),
                ..bulk("t1")
            },
        ),
        (
            "Backlog",
            t1.clone(),
            set_category(TaskStatusCategory::Backlog, Some(TaskStatus::Todo)),
            BulkWrite {
                status: Some(StatusKey::Backlog),
                ..bulk("t1")
            },
        ),
        (
            "a named status",
            t1.clone(),
            TaskChange {
                status_id: ss("s-review"),
                ..set_category(TaskStatusCategory::InProgress, Some(TaskStatus::InProgress))
            },
            BulkWrite {
                status: Some(StatusKey::InProgress),
                status_id: s("s-review"),
                ..bulk("t1")
            },
        ),
        (
            "a move with its subtasks",
            t1.clone(),
            TaskChange {
                bucket_id: s("p2"),
                position: s("z0"),
                ..change()
            },
            BulkWrite {
                bucket_id: s("p2"),
                position: s("z0"),
                ..bulk("t1")
            },
        ),
        (
            "a due date",
            t1.clone(),
            TaskChange {
                due_date: ss("2026-10-19T22:00:00.000Z"),
                ..change()
            },
            BulkWrite {
                due_date: ss("2026-10-19T22:00:00.000Z"),
                ..bulk("t1")
            },
        ),
        (
            "an assignee on a backlog task",
            backlog("b1"),
            TaskChange {
                assignee_id: ss("u2"),
                ..change()
            },
            BulkWrite {
                assignee_id: ss("u2"),
                ..bulk("b1")
            },
        ),
        (
            "a reschedule of a backlog task",
            backlog("b1"),
            TaskChange {
                scheduled_at: ss("2026-11-12T09:00:00.000Z"),
                ..change()
            },
            BulkWrite {
                scheduled_at: s("2026-11-12T09:00:00.000Z"),
                ..bulk("b1")
            },
        ),
        (
            "priority, section and team",
            t1.clone(),
            TaskChange {
                priority: Some(Some(PriorityLevel::High)),
                section_id: ss("s1"),
                team_id: ss("team"),
                ..change()
            },
            BulkWrite {
                priority: Some(Some(PriorityLevel::High)),
                section_id: ss("s1"),
                team_id: ss("team"),
                ..bulk("t1")
            },
        ),
        (
            "a refused one",
            task("tmp-x"),
            set_status(TaskStatus::Done),
            BulkWrite {
                status: Some(StatusKey::Done),
                ..bulk("tmp-x")
            },
        ),
    ];
    for (name, before, single, bulk) in cases {
        let c = ctx_of(&live, &rows);
        assert_eq!(
            plan_task_write(&before, &patch_of_write(&bulk), &c),
            plan_task_write(&before, &single, &c),
            "{name}"
        );
    }
}
