//! NT-9: status keys and groups, check-off rules and subtasks, ported one to one from
//! `apps/app/src/features/tasks/` `status-groups.test.ts` (6), `check-off.test.ts` (10) and
//! `subtasks.test.ts` (14).
//!
//! The trap: a status group, a check-off or an Undo writes the exact status the TypeScript app
//! writes for the same task, or two devices disagree about where a task sits.
//!
//! Not ported, from `status-groups.test.ts`: "one group per status", "across projects the groups
//! stay the status keys" (`helpers.ts` `groupTasks`), "a drop into a status group writes that exact
//! status" (`dnd/drop-mode.ts`, `dnd/drop-write.ts`) and "the group + seeds its status"
//! (`list-group-add.ts`): list views of a later block. In the first case `groupKeyFor(task,
//! "status")` with no set is `statusKeyOf`, which stands in for it. From `check-off.test.ts`:
//! "restoreFocusPlace adds it back" (queue ops, NT-10) and the three `finishOutsideTasks` cases
//! (toasts and the store, the app layer).

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::check_off::{
    check_off_with_subtasks, focus_anchor, undo_check_off, StatusSender, StatusWrite,
};
use moduo_tasks_core::statuses::{
    status_group_key, status_group_of, status_key_of, StatusFields, StatusGroup, StatusKey,
};
use moduo_tasks_core::subtasks::{
    can_nest_under, nested_subtask_ids, subtask_progress, subtasks_by_parent, SubtaskProgress,
};
use moduo_tasks_core::{ProjectStatus, Task};

// ── status-groups.test.ts ───────────────────────────────────────────────────

fn status(id: &str, category: TaskStatusCategory, name: &str, position: f64) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position,
        hidden: false,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
    }
}

fn set() -> Vec<ProjectStatus> {
    use TaskStatusCategory as C;
    vec![
        status("later", C::Backlog, "Later", 0.0),
        status("todo", C::Todo, "To do", 0.0),
        status("building", C::InProgress, "Building", 0.0),
        status("review", C::InProgress, "In review", 1.0),
        status("shipped", C::Done, "Shipped", 0.0),
        status("wontdo", C::WontDo, "Won't do", 0.0),
    ]
}

fn in_progress(id: &str, status_id: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: id.into(),
        position: id.into(),
        status: TaskStatus::InProgress,
        status_category: Some(TaskStatusCategory::InProgress),
        status_id: status_id.map(str::to_string),
        ..Task::default()
    }
}

#[test]
fn a_tasks_group_is_its_own_status_else_its_categorys_first() {
    let review = in_progress("b", Some("review"));
    let fresh = in_progress("c", None);
    assert_eq!(status_group_key(&review, &set()), "review");
    assert_eq!(status_group_key(&fresh, &set()), "building");
    // No set: the status key, as across projects.
    assert_eq!(status_key_of(&review), StatusKey::InProgress);
}

#[test]
fn a_status_group_key_reads_as_its_category_and_status() {
    let review = status_group_of("review", &set()).expect("a group");
    assert_eq!(review.key, StatusKey::InProgress);
    assert_eq!(review.category, TaskStatusCategory::InProgress);
    assert_eq!(
        status_group_of("later", &set()).map(|g| g.category),
        Some(TaskStatusCategory::Backlog)
    );
    assert_eq!(
        status_group_of("done", &set()),
        Some(StatusGroup {
            key: StatusKey::Done,
            category: TaskStatusCategory::Done,
            status: None
        })
    );
    assert_eq!(status_group_of("gone", &set()), None);
}

// ── check-off.test.ts ───────────────────────────────────────────────────────

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: id.into(),
        assignee_id: Some(String::new()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

fn child(id: &str, category: TaskStatusCategory) -> Task {
    Task {
        parent_id: Some("p".into()),
        status_category: Some(category),
        status: category.legacy_status(),
        ..task(id)
    }
}

fn parent_in_progress() -> Task {
    Task {
        status_id: Some("st-progress".into()),
        status_category: Some(TaskStatusCategory::InProgress),
        status: TaskStatus::InProgress,
        ..task("p")
    }
}

#[derive(Default)]
struct FakeStore {
    sent: Vec<StatusWrite>,
    refuse: HashSet<String>,
}

impl FakeStore {
    fn refusing(ids: &[&str]) -> Self {
        FakeStore {
            refuse: ids.iter().map(|s| s.to_string()).collect(),
            ..Self::default()
        }
    }
}

impl StatusSender for FakeStore {
    fn send_status(&mut self, write: StatusWrite) -> Result<(), String> {
        let refused = self.refuse.contains(&write.task_id);
        self.sent.push(write);
        if refused {
            Err("refused".into())
        } else {
            Ok(())
        }
    }
}

fn sent_ids(store: &FakeStore) -> Vec<(String, String)> {
    store
        .sent
        .iter()
        .map(|s| (s.task_id.clone(), s.status.clone()))
        .collect()
}

fn pair(a: &str, b: &str) -> (String, String) {
    (a.into(), b.into())
}

#[test]
fn finishes_the_task_first_then_its_open_subtasks() {
    use TaskStatusCategory as C;
    let parent = Arc::new(parent_in_progress());
    let a = child("a", C::Todo);
    // TypeScript's fixture leaves its legacy status "todo" with the Backlog category.
    let b = Task {
        status: TaskStatus::Todo,
        ..child("b", C::Backlog)
    };
    let closed = child("c", C::Done);
    let mut store = FakeStore::default();
    let out = check_off_with_subtasks(
        &mut store,
        &parent,
        &[parent.clone(), Arc::new(a), Arc::new(b), Arc::new(closed)],
    )
    .expect("finished");
    assert_eq!(
        sent_ids(&store),
        [pair("p", "done"), pair("a", "done"), pair("b", "done")]
    );
    let ids: Vec<&str> = out.subtasks.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, ["a", "b"]);
    assert_eq!(out.refused, 0);
}

#[test]
fn counts_a_refused_subtask_and_leaves_it_out_of_the_undo() {
    use TaskStatusCategory as C;
    let parent = Arc::new(parent_in_progress());
    let mut store = FakeStore::refusing(&["b"]);
    let tasks = [
        parent.clone(),
        Arc::new(child("a", C::Todo)),
        Arc::new(Task {
            status: TaskStatus::Todo,
            ..child("b", C::Backlog)
        }),
    ];
    let out = check_off_with_subtasks(&mut store, &parent, &tasks).expect("finished");
    let ids: Vec<&str> = out.subtasks.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, ["a"]);
    assert_eq!(out.refused, 1);
}

#[test]
fn throws_when_the_task_itself_is_refused_and_sends_nothing_more() {
    let parent = Arc::new(parent_in_progress());
    let mut store = FakeStore::refusing(&["p"]);
    let tasks = [
        parent.clone(),
        Arc::new(child("a", TaskStatusCategory::Todo)),
    ];
    let err = check_off_with_subtasks(&mut store, &parent, &tasks).expect_err("refused");
    assert!(err.contains("refused"));
    let ids: Vec<&str> = store.sent.iter().map(|s| s.task_id.as_str()).collect();
    assert_eq!(ids, ["p"]);
}

#[test]
fn puts_back_each_task_still_done_by_its_own_status_when_it_had_one() {
    use TaskStatusCategory as C;
    let parent = parent_in_progress();
    let a = child("a", C::Todo);
    let b = Task {
        status: TaskStatus::Todo,
        ..child("b", C::Backlog)
    };
    let done = |t: &Task| Task {
        status: TaskStatus::Done,
        status_category: Some(C::Done),
        ..t.to_owned_row()
    };
    let now: HashMap<String, Task> = [
        ("p".to_string(), done(&parent)),
        ("a".to_string(), done(&a)),
        // Reopened by someone since: a later change wins.
        (
            "b".to_string(),
            Task {
                status_category: Some(C::Todo),
                ..b.to_owned_row()
            },
        ),
    ]
    .into_iter()
    .collect();
    let mut store = FakeStore::default();
    let out = undo_check_off(&mut store, &[parent, a, b].map(Arc::new), |id| {
        now.get(id).map(Task::to_owned_row)
    });
    assert_eq!(out.restored, ["p", "a"]);
    assert_eq!(out.failed, 0);
    assert_eq!(
        store.sent,
        [
            StatusWrite {
                task_id: "p".into(),
                status: "st-progress".into(),
                fields: StatusFields {
                    status_id: Some("st-progress".into()),
                    status_category: C::InProgress,
                    status: TaskStatus::InProgress,
                },
            },
            StatusWrite {
                task_id: "a".into(),
                status: "todo".into(),
                fields: StatusFields {
                    status_id: None,
                    status_category: C::Todo,
                    status: TaskStatus::Todo,
                },
            },
        ]
    );
}

fn set_of(ids: &[&str]) -> HashSet<String> {
    ids.iter().map(|s| s.to_string()).collect()
}

#[test]
fn goes_back_after_the_nearest_task_before_it_that_is_still_lined_up() {
    let before = ["a", "b", "c", "d"];
    assert_eq!(
        focus_anchor("c", &before, &set_of(&["a", "d"])).as_deref(),
        Some("a")
    );
    assert_eq!(
        focus_anchor("c", &before, &set_of(&["b", "d"])).as_deref(),
        Some("b")
    );
}

#[test]
fn goes_to_the_top_when_nothing_before_it_is_still_lined_up() {
    assert_eq!(focus_anchor("a", &["a", "b"], &set_of(&["b"])), None);
    assert_eq!(focus_anchor("b", &["a", "b"], &set_of(&[])), None);
}

// ── subtasks.test.ts ────────────────────────────────────────────────────────

fn sub(id: &str, parent: Option<&str>, status: TaskStatus) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b".into(),
        title: id.to_uppercase(),
        position: id.into(),
        parent_id: parent.map(str::to_string),
        assignee_id: Some(String::new()),
        status,
        ..Task::default()
    }
}

fn top(id: &str) -> Task {
    sub(id, None, TaskStatus::Todo)
}

fn under(id: &str, parent: &str) -> Task {
    sub(id, Some(parent), TaskStatus::Todo)
}

#[test]
fn keys_children_by_parent_keeping_incoming_order() {
    let map = subtasks_by_parent(
        &[top("p"), under("c1", "p"), under("c2", "p"), top("other")].map(Arc::new),
    );
    let ids: Vec<&str> = map["p"].iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, ["c1", "c2"]);
    assert!(!map.contains_key("other"));
}

#[test]
fn ignores_a_parent_id_that_doesnt_resolve_in_the_set() {
    assert!(subtasks_by_parent(&[under("c1", "deleted-parent")].map(Arc::new)).is_empty());
}

#[test]
fn ignores_self_referencing_tasks() {
    assert!(subtasks_by_parent(&[under("a", "a")].map(Arc::new)).is_empty());
}

#[test]
fn counts_done_over_total() {
    let p = subtask_progress(
        &[
            sub("a", None, TaskStatus::Done),
            top("b"),
            sub("c", None, TaskStatus::InProgress),
        ]
        .map(Arc::new),
    );
    assert_eq!(p, SubtaskProgress { done: 1, total: 3 });
}

#[test]
fn excludes_archived_subtasks_from_both_sides() {
    let p = subtask_progress(
        &[
            sub("a", None, TaskStatus::Done),
            sub("b", None, TaskStatus::Archived),
        ]
        .map(Arc::new),
    );
    assert_eq!(p, SubtaskProgress { done: 1, total: 1 });
}

#[test]
fn hides_a_subtask_whose_parent_is_in_the_same_scope() {
    assert_eq!(
        nested_subtask_ids(&[top("p"), under("c", "p")].map(Arc::new), true),
        set_of(&["c"])
    );
}

#[test]
fn keeps_a_subtask_top_level_when_its_parent_is_out_of_scope() {
    assert!(nested_subtask_ids(&[under("c", "p")].map(Arc::new), true).is_empty());
}

#[test]
fn nests_nothing_when_nest_is_false() {
    assert!(nested_subtask_ids(&[top("p"), under("c", "p")].map(Arc::new), false).is_empty());
}

fn none(_: &str) -> bool {
    false
}

#[test]
fn allows_a_childless_top_level_task_onto_another_top_level_task() {
    assert!(can_nest_under(&top("a"), &top("b"), none));
}

#[test]
fn rejects_dragging_a_task_onto_itself() {
    assert!(!can_nest_under(&top("a"), &top("a"), none));
}

#[test]
fn rejects_when_the_active_task_has_children() {
    assert!(!can_nest_under(&top("a"), &top("b"), |id| id == "a"));
}

#[test]
fn rejects_when_the_target_is_already_a_subtask() {
    assert!(!can_nest_under(&top("a"), &under("b", "p"), none));
}

#[test]
fn rejects_re_dropping_onto_the_current_parent() {
    assert!(!can_nest_under(&under("a", "p"), &top("p"), none));
}

#[test]
fn allows_re_parenting_a_childless_subtask_onto_a_different_top_level_task() {
    assert!(can_nest_under(&under("a", "p"), &top("q"), none));
}
