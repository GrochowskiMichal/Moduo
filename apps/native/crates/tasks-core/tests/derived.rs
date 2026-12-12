//! NT-9: the shared Tasks selectors, ported one to one from
//! `apps/app/src/features/tasks/derived.test.ts` (8).
//!
//! The trap: a selector hands back the same `Arc` while its inputs are the same `Arc`s, so a list's
//! redraw check (pointer identity) holds; building a new list on every call redraws every frame.

use std::sync::Arc;

use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::derived::TasksSelectors;
use moduo_tasks_core::table::rows_of;
use moduo_tasks_core::{Bucket, Task, TaskQueueEntry, TaskRelation};

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: id.into(),
        assignee_id: Some(String::new()),
        ..Task::default()
    }
}

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u-me".into(),
        name: id.into(),
        is_system: false,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn relation(blocker: &str, blocked: &str) -> TaskRelation {
    TaskRelation {
        id: format!("{blocker}>{blocked}"),
        workspace_id: "w1".into(),
        blocker_task_id: blocker.into(),
        blocked_task_id: blocked.into(),
        created_at: String::new(),
    }
}

fn entry(task_id: &str, position: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("u-me:{task_id}"),
        workspace_id: "w1".into(),
        user_id: "u-me".into(),
        task_id: task_id.into(),
        position: position.into(),
        queued_at: "2026-10-08T10:00:00Z".into(),
        updated_at: "2026-10-08T10:00:00Z".into(),
    }
}

fn ids(tasks: &[Arc<Task>]) -> Vec<&str> {
    tasks.iter().map(|t| t.id.as_str()).collect()
}

#[test]
fn returns_the_same_result_for_the_same_rows_and_a_new_one_when_they_change() {
    let s = TasksSelectors::default();
    let rows = rows_of(vec![task("b"), task("a")]);
    let live = s.live_tasks_of(&rows);
    assert!(Arc::ptr_eq(&s.live_tasks_of(&rows), &live));
    assert!(Arc::ptr_eq(
        &s.open_task_count_by_bucket_of(&live),
        &s.open_task_count_by_bucket_of(&live)
    ));
    assert!(Arc::ptr_eq(
        &s.task_by_id_of(&live),
        &s.task_by_id_of(&live)
    ));

    let mut next = (*rows).clone();
    next.push(Arc::new(task("c")));
    let next = Arc::new(next);
    assert!(!Arc::ptr_eq(&s.live_tasks_of(&next), &live));
}

#[test]
fn a_two_input_selector_recomputes_when_the_second_input_changes() {
    let s = TasksSelectors::default();
    let live = s.live_tasks_of(&rows_of(vec![task("a"), task("b")]));
    let r1 = Arc::new(vec![relation("a", "b")]);
    assert!(Arc::ptr_eq(
        &s.blocked_task_ids_of(&live, &r1),
        &s.blocked_task_ids_of(&live, &r1)
    ));
    let r2 = Arc::new((*r1).clone());
    assert!(!Arc::ptr_eq(
        &s.blocked_task_ids_of(&live, &r2),
        &s.blocked_task_ids_of(&live, &r1)
    ));
}

#[test]
fn queued_tasks_are_cached_on_all_three_inputs() {
    let s = TasksSelectors::default();
    let live = s.live_tasks_of(&rows_of(vec![task("a"), task("b")]));
    let mine = Arc::new(vec![entry("b", "a0"), entry("a", "a1")]);
    let kept: Arc<Vec<TaskQueueEntry>> = Arc::new(vec![]);
    let first = s.queued_tasks_of(&mine, &kept, &live);
    assert!(Arc::ptr_eq(&s.queued_tasks_of(&mine, &kept, &live), &first));
    assert_eq!(ids(&first), ["b", "a"]);
    assert!(!Arc::ptr_eq(
        &s.queued_tasks_of(&mine, &Arc::new(vec![]), &live),
        &first
    ));
}

#[test]
fn live_tasks_drop_deleted_rows_and_sort_by_position() {
    let s = TasksSelectors::default();
    let rows = rows_of(vec![
        task("c"),
        task("a"),
        Task {
            deleted_at: Some("2026-10-01T00:00:00Z".into()),
            ..task("b")
        },
    ]);
    assert_eq!(ids(&s.live_tasks_of(&rows)), ["a", "c"]);
    assert_eq!(ids(&rows), ["c", "a", "b"]);
}

#[test]
fn prefers_your_own_inbox_over_a_teammates_and_keeps_it_out_of_the_user_buckets() {
    let s = TasksSelectors::default();
    let rows = Arc::new(vec![
        Bucket {
            is_system: true,
            owner_id: "u-ola".into(),
            ..bucket("theirs")
        },
        Bucket {
            is_system: true,
            owner_id: "u-me".into(),
            ..bucket("mine")
        },
        bucket("p2"),
        bucket("p1"),
    ]);
    let me = Some("u-me".to_string());
    let x = Some("u-x".to_string());
    assert_eq!(
        s.inbox_of(&rows, &me)
            .as_ref()
            .as_ref()
            .map(|b| b.id.as_str()),
        Some("mine")
    );
    assert_eq!(
        s.inbox_of(&rows, &x)
            .as_ref()
            .as_ref()
            .map(|b| b.id.as_str()),
        Some("theirs")
    );
    let user: Vec<String> = s
        .user_buckets_of(&rows)
        .iter()
        .map(|b| b.id.clone())
        .collect();
    assert_eq!(user, ["p1", "p2"]);
}

#[test]
fn blockers_and_dependents_point_both_ways_and_skip_deleted_tasks() {
    let s = TasksSelectors::default();
    let live = s.live_tasks_of(&rows_of(vec![task("a"), task("b"), task("c")]));
    let rels = Arc::new(vec![relation("a", "b"), relation("gone", "c")]);
    let blockers = s.blockers_by_task_of(&live, &rels);
    assert_eq!(ids(&blockers["b"]), ["a"]);
    assert!(!blockers.contains_key("c"));
    assert_eq!(ids(&s.dependents_by_task_of(&live, &rels)["a"]), ["b"]);
}

#[test]
fn subtasks_leave_out_archived_children() {
    let s = TasksSelectors::default();
    let live = s.live_tasks_of(&rows_of(vec![
        task("p"),
        Task {
            parent_id: Some("p".into()),
            ..task("c1")
        },
        Task {
            parent_id: Some("p".into()),
            status: TaskStatus::Archived,
            ..task("c2")
        },
    ]));
    assert_eq!(ids(&s.subtasks_by_parent_of(&live)["p"]), ["c1"]);
}

#[test]
fn counts_open_tasks_scheduled_in_the_past_per_bucket_and_keys_on_the_day() {
    let s = TasksSelectors::default();
    let live = s.live_tasks_of(&rows_of(vec![
        Task {
            scheduled_at: Some("2000-01-01T09:00:00Z".into()),
            ..task("late")
        },
        Task {
            scheduled_at: Some("2999-01-01T09:00:00Z".into()),
            ..task("later")
        },
        Task {
            scheduled_at: Some("2000-01-01T09:00:00Z".into()),
            status: TaskStatus::Done,
            ..task("done")
        },
    ]));
    let today = s.drift_count_by_bucket_of(&live, "2026-10-20");
    assert_eq!(today.get("b1"), Some(&1));
    assert!(Arc::ptr_eq(
        &s.drift_count_by_bucket_of(&live, "2026-10-20"),
        &today
    ));
    assert!(!Arc::ptr_eq(
        &s.drift_count_by_bucket_of(&live, "2026-10-21"),
        &today
    ));
}
