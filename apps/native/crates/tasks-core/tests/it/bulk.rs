//! NT-31 contract: bulk edits on a selection, one to one from
//! `apps/app/src/features/tasks/bulk.test.ts` (all 13 cases), against `bulk.ts`: one write per
//! task that would change, the subtasks a check-off brings along (call 87), Date for repeats (just
//! the occurrences by default), and what the toast says, "3 of 4 changed" naming the one refused.
//!
//! The TS runs in the device's zone; these run in UTC, so a day is UTC midnight.
//!
//! The trap: a bulk change skips the tasks it wouldn't change, and the toast counts the selected
//! tasks apart from the ones brought along.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use jiff::ZonedDateTime;
use moduo_contracts::task_rows::due_on_to_local_instant;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::bulk::{
    bulk_result_text, end_positions, plan_bulk, positions_after, shared_value, single_project,
    BulkChange, BulkContext, BulkDate, BulkNames, BulkRefusal, BulkText, RepeatChoice, Shared,
};
use moduo_tasks_core::repeat::recurrence::RecurrenceRule;
use moduo_tasks_core::statuses::{StatusKey, StatusTarget};
use moduo_tasks_core::{ProjectStatus, Task};

// Wednesday, Oct 14 2026, 10:00.
fn now() -> ZonedDateTime {
    date(2026, 10, 14)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

fn day(d: i8) -> Option<String> {
    due_on_to_local_instant(Some(&format!("2026-10-{d:02}")), &TimeZone::UTC)
}

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        status_category: Some(TaskStatusCategory::Todo),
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

fn review() -> ProjectStatus {
    ProjectStatus {
        id: "s-review".into(),
        workspace_id: "w1".into(),
        project_id: Some("p1".into()),
        category: TaskStatusCategory::InProgress,
        name: "In review".into(),
        position: 2.0,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn statuses_for(bucket: &str) -> Vec<ProjectStatus> {
    if bucket == "p1" {
        vec![review()]
    } else {
        Vec::new()
    }
}

fn arcs<const N: usize>(tasks: [Task; N]) -> [Arc<Task>; N] {
    tasks.map(Arc::new)
}

fn ctx(all: &[Arc<Task>]) -> BulkContext<'_> {
    BulkContext {
        all,
        statuses_for: &statuses_for,
        names: BulkNames {
            project: Box::new(|id| {
                if id == "p2" {
                    "Website".into()
                } else {
                    id.into()
                }
            }),
            person: Box::new(|id| if id == "sam" { "Sam".into() } else { id.into() }),
            section: Box::new(|id| {
                if id.is_some() {
                    "Design".into()
                } else {
                    "No section".into()
                }
            }),
            team: Box::new(|id| {
                if id.is_some() {
                    "Design".into()
                } else {
                    "No team".into()
                }
            }),
        },
        now: now(),
    }
}

fn ids(plan: &moduo_tasks_core::bulk::BulkPlan) -> Vec<&str> {
    plan.writes.iter().map(|w| w.task_id.as_str()).collect()
}

// ── bulk edits (AC4.6, AC11.9) ───────────────────────────────────────────────

#[test]
fn complete_finishes_the_open_ones_and_their_open_subtasks_once() {
    let parent = task("parent");
    let sub = Task {
        parent_id: Some("parent".into()),
        ..task("sub")
    };
    let done_sub = Task {
        parent_id: Some("parent".into()),
        ..closed("done-sub", TaskStatus::Done, TaskStatusCategory::Done)
    };
    let other = task("other");
    let [parent, sub, done_sub, other] = arcs([parent, sub, done_sub, other]);
    let all = vec![parent.clone(), sub, done_sub, other.clone()];
    let plan = plan_bulk(&[parent, other], &BulkChange::Complete, &ctx(&all));
    let got: Vec<(&str, Option<StatusKey>)> = plan
        .writes
        .iter()
        .map(|w| (w.task_id.as_str(), w.status))
        .collect();
    assert_eq!(
        got,
        vec![
            ("parent", Some(StatusKey::Done)),
            ("other", Some(StatusKey::Done)),
            ("sub", Some(StatusKey::Done)),
        ]
    );
    assert_eq!(plan.followers, vec!["sub".to_string()]);
    assert_eq!((plan.label)(2, 1), "Completed 2 tasks · also 1 subtask");
}

#[test]
fn complete_on_a_selection_thats_all_closed_reopens_it() {
    let a = closed("a", TaskStatus::Done, TaskStatusCategory::Done);
    let b = closed("b", TaskStatus::Archived, TaskStatusCategory::WontDo);
    let [a, b] = arcs([a, b]);
    let all = vec![a.clone(), b.clone()];
    let plan = plan_bulk(&[a, b], &BulkChange::Complete, &ctx(&all));
    let got: Vec<Option<StatusKey>> = plan.writes.iter().map(|w| w.status).collect();
    assert_eq!(got, vec![Some(StatusKey::Todo), Some(StatusKey::Todo)]);
    assert_eq!((plan.label)(2, 0), "Reopened 2 tasks");
}

#[test]
fn status_by_name_goes_by_id_where_the_project_has_it_by_category_elsewhere() {
    let here = task("here");
    let there = Task {
        bucket_id: "p2".into(),
        ..task("there")
    };
    let already = Task {
        status_id: Some("s-review".into()),
        status: TaskStatus::InProgress,
        status_category: Some(TaskStatusCategory::InProgress),
        ..task("already")
    };
    let [here, there, already] = arcs([here, there, already]);
    let all = vec![here.clone(), there.clone(), already.clone()];
    let plan = plan_bulk(
        &[here, there, already],
        &BulkChange::Status(StatusTarget::StatusId("s-review".into())),
        &ctx(&all),
    );
    assert_eq!(ids(&plan), vec!["here", "there"]);
    assert_eq!(plan.writes[0].status, Some(StatusKey::InProgress));
    assert_eq!(plan.writes[0].status_id.as_deref(), Some("s-review"));
    assert_eq!(plan.writes[1].status, Some(StatusKey::InProgress));
    assert_eq!(plan.writes[1].status_id, None);
    assert_eq!((plan.label)(2, 0), "Moved 2 tasks to In review");
}

#[test]
fn skips_the_tasks_that_already_have_the_value() {
    let a = Task {
        assignee_id: Some("sam".into()),
        ..task("a")
    };
    let b = Task {
        assignee_id: None,
        ..task("b")
    };
    let [a, b] = arcs([a, b]);
    let all = vec![a.clone(), b.clone()];
    let plan = plan_bulk(&[a, b], &BulkChange::Assign(Some("sam".into())), &ctx(&all));
    assert_eq!(ids(&plan), vec!["b"]);
    assert_eq!(plan.writes[0].assignee_id, Some(Some("sam".to_string())));
    assert_eq!((plan.label)(1, 0), "Assigned 1 task to Sam");
}

#[test]
fn move_puts_them_at_the_projects_end_in_order_a_subtask_going_with_its_parent() {
    let end = Task {
        bucket_id: "p2".into(),
        position: "m".into(),
        ..task("z-end")
    };
    let parent = Task {
        position: "a".into(),
        ..task("parent")
    };
    let sub = Task {
        parent_id: Some("parent".into()),
        position: "b".into(),
        ..task("sub")
    };
    let lone = Task {
        position: "c".into(),
        ..task("loose")
    };
    let [parent, sub, lone, end] = arcs([parent, sub, lone, end]);
    let all = vec![parent.clone(), sub.clone(), lone.clone(), end];
    let plan = plan_bulk(
        &[parent, sub, lone],
        &BulkChange::Project("p2".into()),
        &ctx(&all),
    );
    assert_eq!(ids(&plan), vec!["parent", "loose"]);
    let p1 = plan.writes[0].position.clone().unwrap_or_default();
    let p2 = plan.writes[1].position.clone().unwrap_or_default();
    assert!(p1.as_str() > "m" && p2 > p1, "{p1} {p2}");
    assert_eq!((plan.label)(2, 0), "Moved 2 tasks to Website");
}

#[test]
fn section_changes_only_the_tasks_of_the_sections_project() {
    let a = task("a");
    let b = Task {
        bucket_id: "p2".into(),
        ..task("b")
    };
    let [a, b] = arcs([a, b]);
    let all = vec![a.clone(), b.clone()];
    let plan = plan_bulk(
        &[a, b],
        &BulkChange::Section {
            section_id: Some("sec".into()),
            project_id: Some("p1".into()),
        },
        &ctx(&all),
    );
    assert_eq!(ids(&plan), vec!["a"]);
    assert_eq!(plan.writes[0].section_id, Some(Some("sec".to_string())));
}

#[test]
fn date_plus_one_day_moves_each_from_its_own_date_a_dateless_one_becomes_tomorrow() {
    let dated = Task {
        due_date: day(20),
        due_on: Some("2026-10-20".into()),
        ..task("dated")
    };
    let none = task("none");
    let [dated, none] = arcs([dated, none]);
    let all = vec![dated.clone(), none.clone()];
    let plan = plan_bulk(
        &[dated, none],
        &BulkChange::Date {
            to: BulkDate::Shift(1),
            repeats: RepeatChoice::One,
        },
        &ctx(&all),
    );
    assert_eq!(ids(&plan), vec!["dated", "none"]);
    assert_eq!(plan.writes[0].due_date, Some(day(21)));
    assert_eq!(plan.writes[1].due_date, Some(day(15)));
    assert_eq!((plan.label)(2, 0), "Moved 2 tasks a day later");
}

#[test]
fn date_on_a_repeat_moves_just_this_occurrence_unless_the_patterns_are_asked_for() {
    let rule = RecurrenceRule::new("FREQ=WEEKLY;BYDAY=WE", None);
    let repeat = Task {
        due_date: day(14),
        due_on: Some("2026-10-14".into()),
        recurrence: Some(rule.to_value()),
        ..task("repeat")
    };
    let repeat = Arc::new(repeat);
    let all = vec![repeat.clone()];
    let one = plan_bulk(
        std::slice::from_ref(&repeat),
        &BulkChange::Date {
            to: BulkDate::Day("2026-10-15".into()),
            repeats: RepeatChoice::One,
        },
        &ctx(&all),
    );
    assert_eq!(ids(&one), vec!["repeat"]);
    assert_eq!(one.writes[0].occurrence_on.as_deref(), Some("2026-10-15"));
    assert_eq!(one.writes[0].due_date, None);
    assert_eq!((one.label)(1, 0), "1 task due Tomorrow");
    let pattern = plan_bulk(
        &[repeat],
        &BulkChange::Date {
            to: BulkDate::Day("2026-10-15".into()),
            repeats: RepeatChoice::Pattern,
        },
        &ctx(&all),
    );
    let rrule = pattern.writes[0]
        .recurrence
        .clone()
        .flatten()
        .and_then(|v| RecurrenceRule::from_value(&v))
        .map(|r| r.rrule);
    assert_eq!(rrule.as_deref(), Some("FREQ=WEEKLY;BYDAY=TH"));
    assert_eq!(pattern.writes[0].due_date, Some(day(15)));
}

#[test]
fn places_several_after_the_task_you_held_before_the_next_one() {
    let all = arcs([task("a"), task("b"), task("c")]);
    let after = positions_after("a", 2, &all, &["c".to_string()]);
    assert!(after[0].as_str() > "a" && after[1] > after[0] && after[1].as_str() < "b");
    let ends = end_positions(2, "p1", &all, &[]);
    assert!(ends[0].as_str() > "c" && ends[1] > ends[0]);
}

// ── what the toast says (spec edge case: one read-only of four) ──────────────

fn refusal(title: &str, message: &str) -> BulkRefusal {
    BulkRefusal {
        title: title.into(),
        message: message.into(),
        partial: false,
    }
}

#[test]
fn names_the_one_refused_task_and_counts_the_rest() {
    let text = bulk_result_text(
        "Moved 4 tasks to Website",
        3,
        4,
        &[refusal(
            "Pricing copy",
            "You don't have access to this task.",
        )],
    );
    assert_eq!(
        text,
        BulkText {
            title: "3 of 4 changed".into(),
            description: Some("“Pricing copy” is read-only to you.".into()),
        }
    );
}

#[test]
fn counts_several_refusals_without_naming_them() {
    let text = bulk_result_text(
        "x",
        1,
        3,
        &[
            refusal("a", "Task not found in this workspace."),
            refusal("b", "Task not found in this workspace."),
        ],
    );
    assert_eq!(text.description.as_deref(), Some("2 are read-only to you."));
}

#[test]
fn says_the_change_alone_when_every_one_saved() {
    assert_eq!(
        bulk_result_text("Completed 4 tasks", 4, 4, &[]),
        BulkText {
            title: "Completed 4 tasks".into(),
            description: None,
        }
    );
}

// ── the panel's Mixed ────────────────────────────────────────────────────────

#[test]
fn one_shared_value_or_mixed() {
    let a = Task {
        priority: Some(PriorityLevel::High),
        ..task("a")
    };
    let b = Task {
        priority: Some(PriorityLevel::High),
        ..task("b")
    };
    let c = Task {
        priority: None,
        bucket_id: "p2".into(),
        ..task("c")
    };
    let [a, b, c] = arcs([a, b, c]);
    assert_eq!(
        shared_value(&[a.clone(), b.clone()], |t| t.priority),
        Shared::Value(Some(PriorityLevel::High))
    );
    assert_eq!(
        shared_value(&[a.clone(), c.clone()], |t| t.priority),
        Shared::Mixed
    );
    assert_eq!(single_project(&[a.clone(), b]).as_deref(), Some("p1"));
    assert_eq!(single_project(&[a, c]), None);
}
