//! NT-33 contract: a task dropped on the rail, a drag of a whole selection and the move keys, one to
//! one from `dnd/rail-drop.test.ts` (all 13), `dnd/multi-drop.test.ts` (all 4) and `row-keys.ts`
//! `stepPosition` (no TS case of its own). Apart from `drops.rs` to keep both under 32 KB.
//!
//! dnd-kit's `railCollision` is `rail_hit` here: the rail rows hit by the pointer, prefix-filtered;
//! the droppable's `data` round-trip is the id's (`as_rail_drop_target` parses the id).
//!
//! The traps: a project task never goes into the Inbox by a drag, and a drop on a project row
//! carries the subtasks to the end of that project.

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::drops::{
    as_rail_drop_target, bucket_end_position, is_side_droppable, many_label, multi_drop_label,
    multi_drop_writes, project_move_write, rail_drop_action, rail_droppable_id, rail_hit,
    step_position, DropNames, Point, RailDropAction, RailDropTarget, Rect,
};
use moduo_tasks_core::statuses::StatusKey;
use moduo_tasks_core::write_plan::BulkWrite;

fn task(id: &str, position: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: id.into(),
        position: position.into(),
        ..Task::default()
    }
}

fn w(id: &str) -> BulkWrite {
    BulkWrite {
        task_id: id.into(),
        ..BulkWrite::default()
    }
}

fn action(target: &RailDropTarget, t: &Task, me: Option<&str>) -> Option<RailDropAction> {
    rail_drop_action(target, t, &["queued".to_string()], me, Some("inbox"))
}

fn bucket(id: &str) -> RailDropTarget {
    RailDropTarget::Bucket(id.into())
}

// ── railDropAction ──────────────────────────────────────────────────────────

#[test]
fn a_bucket_row_moves_the_task_unless_its_already_there() {
    let t = task("t", "a");
    assert_eq!(
        action(&bucket("b2"), &t, Some("me")),
        Some(RailDropAction::Move {
            task_id: "t".into(),
            bucket_id: "b2".into()
        })
    );
    assert_eq!(action(&bucket("b1"), &t, Some("me")), None);
}

#[test]
fn the_inbox_row_does_nothing() {
    assert_eq!(action(&bucket("inbox"), &task("t", "a"), Some("me")), None);
    let inboxed = Task {
        bucket_id: "inbox".into(),
        ..task("t", "a")
    };
    assert_eq!(action(&bucket("inbox"), &inboxed, Some("me")), None);
}

#[test]
fn the_queue_row_adds_it_to_my_queue_unless_queued_or_done() {
    let q = RailDropTarget::Queue;
    assert_eq!(
        action(&q, &task("t", "a"), Some("me")),
        Some(RailDropAction::Queue {
            task_id: "t".into()
        })
    );
    assert_eq!(action(&q, &task("queued", "a"), Some("me")), None);
    let done = Task {
        status: TaskStatus::Done,
        status_category: Some(TaskStatusCategory::Done),
        ..task("t", "a")
    };
    assert_eq!(action(&q, &done, Some("me")), None);
}

#[test]
fn my_tasks_assigns_it_to_me_unless_its_mine() {
    let m = RailDropTarget::Mine;
    let yours = Task {
        assignee_id: Some("you".into()),
        ..task("t", "a")
    };
    assert_eq!(
        action(&m, &yours, Some("me")),
        Some(RailDropAction::AssignMe {
            task_id: "t".into(),
            user_id: "me".into()
        })
    );
    let mine = Task {
        assignee_id: Some("me".into()),
        ..task("t", "a")
    };
    assert_eq!(action(&m, &mine, Some("me")), None);
    assert_eq!(action(&m, &task("t", "a"), None), None);
}

// ── rail droppable ids ──────────────────────────────────────────────────────

#[test]
fn round_trips_the_target_through_the_droppable_id() {
    assert_eq!(rail_droppable_id(&bucket("b2")), "rail:bucket:b2");
    assert_eq!(rail_droppable_id(&RailDropTarget::Queue), "rail:queue");
    assert_eq!(as_rail_drop_target("rail:bucket:b2"), Some(bucket("b2")));
    assert_eq!(as_rail_drop_target("rail:bucket"), None);
    assert_eq!(as_rail_drop_target("onto-task:x"), None);
    assert_eq!(as_rail_drop_target(""), None);
}

#[test]
fn rail_and_hub_droppables_are_side_targets_centre_ones_arent() {
    assert!(is_side_droppable("rail:queue"));
    assert!(is_side_droppable("link:task:x"));
    assert!(!is_side_droppable("col:status:todo"));
    assert!(!is_side_droppable("task-id"));
}

// ── railCollision → rail_hit ────────────────────────────────────────────────

fn rect(top: f32, left: f32, width: f32, height: f32) -> Rect {
    Rect {
        left,
        top,
        width,
        height,
    }
}

fn rects() -> Vec<(String, Rect)> {
    vec![
        ("rail:queue".into(), rect(0., 0., 200., 32.)),
        ("rail:bucket:b2".into(), rect(40., 0., 200., 32.)),
        // a centre droppable under the same point
        ("col:status:todo".into(), rect(0., 0., 400., 400.)),
    ]
}

#[test]
fn hits_only_the_rail_row_under_the_pointer() {
    assert_eq!(
        rail_hit(Some(Point { x: 10., y: 50. }), &rects()),
        vec!["rail:bucket:b2"]
    );
    assert_eq!(
        rail_hit(Some(Point { x: 10., y: 10. }), &rects()),
        vec!["rail:queue"]
    );
}

#[test]
fn is_empty_off_the_rail_whatever_centre_droppable_is_there() {
    assert!(rail_hit(Some(Point { x: 300., y: 300. }), &rects()).is_empty());
}

#[test]
fn is_empty_without_a_pointer() {
    assert!(rail_hit(None, &rects()).is_empty());
}

// ── projectMoveWrite ────────────────────────────────────────────────────────

#[test]
fn moves_a_top_level_task_its_subtasks_follow() {
    assert_eq!(
        project_move_write(&task("p", "a"), "b2", None),
        BulkWrite {
            bucket_id: Some("b2".into()),
            ..w("p")
        }
    );
}

#[test]
fn a_subtask_moved_on_its_own_comes_out_of_its_parent() {
    let sub = Task {
        parent_id: Some("p".into()),
        ..task("s", "a")
    };
    let in_b1 = task("p", "a");
    assert_eq!(
        project_move_write(&sub, "b2", Some(&in_b1)),
        BulkWrite {
            bucket_id: Some("b2".into()),
            parent_id: Some(None),
            ..w("s")
        }
    );
    let in_b2 = Task {
        bucket_id: "b2".into(),
        ..task("p", "a")
    };
    assert_eq!(
        project_move_write(&sub, "b2", Some(&in_b2)),
        BulkWrite {
            bucket_id: Some("b2".into()),
            ..w("s")
        }
    );
}

// ── bucketEndPosition ───────────────────────────────────────────────────────

fn end_all() -> Vec<Arc<Task>> {
    vec![
        task("p", "0000000010"),
        Task {
            bucket_id: "b2".into(),
            ..task("x", "0000000020")
        },
        Task {
            parent_id: Some("p".into()),
            ..task("s1", "0000000030")
        },
        task("y", "0000000050"),
    ]
    .into_iter()
    .map(Arc::new)
    .collect()
}

#[test]
fn lands_after_the_projects_last_task_before_what_follows_it() {
    let pos = bucket_end_position(&["p".into(), "s1".into()], "b2", &end_all());
    assert!(
        pos.as_str() > "0000000020" && pos.as_str() < "0000000050",
        "{pos}"
    );
}

#[test]
fn an_empty_project_takes_the_very_end() {
    let pos = bucket_end_position(&["y".into()], "b9", &end_all());
    assert!(pos.as_str() > "0000000030", "{pos}");
}

// ── multi-drop.test.ts ──────────────────────────────────────────────────────

fn mtask(id: &str) -> Task {
    Task {
        bucket_id: "p1".into(),
        status_category: Some(TaskStatusCategory::Todo),
        ..task(id, id)
    }
}

fn ids(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

#[test]
fn copies_a_status_to_every_selected_task_skipping_one_already_there() {
    let (a, b) = (Arc::new(mtask("a")), Arc::new(mtask("b")));
    let c = Arc::new(Task {
        status: TaskStatus::InProgress,
        status_category: Some(TaskStatusCategory::InProgress),
        ..mtask("c")
    });
    let write = BulkWrite {
        status: Some(StatusKey::InProgress),
        ..w("a")
    };
    let got = multi_drop_writes(&write, &a, &ids(&["a", "b", "c"]), &[a.clone(), b, c]);
    let want = vec![
        BulkWrite {
            status: Some(StatusKey::InProgress),
            ..w("a")
        },
        BulkWrite {
            status: Some(StatusKey::InProgress),
            ..w("b")
        },
    ];
    assert_eq!(got, want);
}

#[test]
fn lines_the_rest_up_right_behind_the_held_tasks_new_place() {
    let all = vec![
        Arc::new(mtask("a")),
        Arc::new(mtask("b")),
        Arc::new(mtask("c")),
        Arc::new(mtask("d")),
    ];
    let write = BulkWrite {
        position: Some("c5".into()),
        ..w("c")
    };
    let got = multi_drop_writes(&write, &all[2], &ids(&["a", "c"]), &all);
    let held = got.iter().find(|w| w.task_id == "c").unwrap();
    let other = got.iter().find(|w| w.task_id == "a").unwrap();
    assert_eq!(held.position.as_deref(), Some("c5"));
    let p = other.position.clone().unwrap_or_default();
    assert!(p.as_str() > "c5" && p.as_str() < "d", "{p}");
}

#[test]
fn nests_the_rest_under_the_target_but_never_a_parent_or_the_target_itself() {
    let target = mtask("target");
    let parent = mtask("parent");
    let child = Task {
        parent_id: Some("parent".into()),
        ..mtask("child")
    };
    let lone = Arc::new(mtask("loose"));
    let write = BulkWrite {
        parent_id: Some(Some("target".into())),
        ..w("loose")
    };
    let got = multi_drop_writes(
        &write,
        &lone,
        &ids(&["loose", "parent", "target"]),
        &[
            Arc::new(target),
            Arc::new(parent),
            Arc::new(child),
            lone.clone(),
        ],
    );
    let got: Vec<&str> = got.iter().map(|w| w.task_id.as_str()).collect();
    assert_eq!(got, vec!["loose"]);
}

#[test]
fn moves_a_selection_into_another_project_each_to_the_projects_end() {
    let end = Arc::new(Task {
        bucket_id: "p2".into(),
        ..mtask("z")
    });
    let (a, b) = (Arc::new(mtask("a")), Arc::new(mtask("b")));
    let write = BulkWrite {
        bucket_id: Some("p2".into()),
        ..w("a")
    };
    let got = multi_drop_writes(&write, &a, &ids(&["a", "b"]), &[a.clone(), b, end]);
    let pairs: Vec<(&str, Option<&str>)> = got
        .iter()
        .map(|w| (w.task_id.as_str(), w.bucket_id.as_deref()))
        .collect();
    assert_eq!(pairs, vec![("a", Some("p2")), ("b", Some("p2"))]);
    assert!(got[0].position.clone().unwrap_or_default().as_str() > "z");
    let names = DropNames {
        bucket_name: Box::new(|id| {
            if id == "p2" {
                "Website".into()
            } else {
                id.into()
            }
        }),
        assignee_name: Box::new(|id| id.into()),
        task_title: Box::new(|id| id.into()),
        status_name: Box::new(|_| None),
    };
    assert_eq!(
        multi_drop_label(&write, 2, &names),
        "Moved 2 tasks to Website"
    );
    assert_eq!(many_label("Moved to Done", 3), "Moved to Done · 3 tasks");
}

// ── row-keys.ts stepPosition ────────────────────────────────────────────────

#[test]
fn step_position_lands_past_the_neighbour_or_nowhere_at_an_end() {
    let all = vec![
        Arc::new(task("a", "0000000010")),
        Arc::new(task("b", "0000000020")),
        Arc::new(task("c", "0000000030")),
    ];
    let down = step_position(&all, &all, &all[0], 1).unwrap();
    assert!(
        down.as_str() > "0000000020" && down.as_str() < "0000000030",
        "{down}"
    );
    let up = step_position(&all, &all, &all[2], -1).unwrap();
    assert!(
        up.as_str() > "0000000010" && up.as_str() < "0000000020",
        "{up}"
    );
    assert_eq!(step_position(&all, &all, &all[2], 1), None);
}
