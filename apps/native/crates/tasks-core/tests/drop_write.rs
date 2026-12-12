//! NT-32 contract: a drop's one write shape, its Undo (never over a newer change) and what its
//! toast says, one to one from `apps/app/src/features/tasks/dnd/drop-write.test.ts` (all 7). Apart from
//! `drops.rs` to keep both under 32 KB.

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus};
use moduo_tasks_core::drops::{
    drop_label, undo_write, write_from_plan, DropNames, GroupFieldPatch, ListDropPlan,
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

fn bare(id: &str) -> ListDropPlan {
    ListDropPlan {
        task_id: id.into(),
        ..ListDropPlan::default()
    }
}

// ── drop-write.test.ts ───────────────────────────────────────────────────────

fn base() -> Task {
    Task {
        title: "Write the brief".into(),
        ..task("t", "0000000010")
    }
}

fn names() -> DropNames {
    DropNames {
        bucket_name: Box::new(|id| {
            if id == "b2" {
                "Website".into()
            } else {
                "Inbox".into()
            }
        }),
        assignee_name: Box::new(|id| {
            if id == "u1" {
                "Sam".into()
            } else {
                "you".into()
            }
        }),
        task_title: Box::new(|id| {
            if id == "p" {
                "Plan launch".into()
            } else {
                "Untitled".into()
            }
        }),
        status_name: Box::new(|_| None),
    }
}

fn w(id: &str) -> BulkWrite {
    BulkWrite {
        task_id: id.into(),
        ..BulkWrite::default()
    }
}

#[test]
fn flattens_a_plan_into_the_one_write_shape() {
    let p = ListDropPlan {
        parent_id: Some(None),
        position: Some("0000000015".into()),
        fields: Some(GroupFieldPatch {
            status: Some(StatusKey::Done),
            ..Default::default()
        }),
        ..bare("t")
    };
    assert_eq!(
        write_from_plan(&p),
        BulkWrite {
            parent_id: Some(None),
            position: Some("0000000015".into()),
            status: Some(StatusKey::Done),
            ..w("t")
        }
    );
    let p = ListDropPlan {
        bucket_id: Some("b2".into()),
        fields: Some(GroupFieldPatch {
            assignee_id: Some(None),
            ..Default::default()
        }),
        ..bare("t")
    };
    assert_eq!(
        write_from_plan(&p),
        BulkWrite {
            bucket_id: Some("b2".into()),
            assignee_id: Some(None),
            ..w("t")
        }
    );
}

fn moved_write() -> BulkWrite {
    BulkWrite {
        bucket_id: Some("b2".into()),
        position: Some("0000000099".into()),
        status: Some(StatusKey::Done),
        ..w("t")
    }
}

fn moved_after() -> Task {
    Task {
        bucket_id: "b2".into(),
        position: "0000000099".into(),
        status: TaskStatus::Done,
        ..base()
    }
}

#[test]
fn undo_puts_back_every_field_the_drop_changed() {
    let u = undo_write(&moved_write(), &base(), &moved_after(), &moved_after());
    assert_eq!(
        u.write,
        Some(BulkWrite {
            bucket_id: Some("b1".into()),
            position: Some("0000000010".into()),
            status: Some(StatusKey::Todo),
            ..w("t")
        })
    );
    assert!(u.kept.is_empty());
}

#[test]
fn undo_leaves_a_field_someone_changed_since_and_says_which() {
    let current = Task {
        status: TaskStatus::InProgress,
        ..moved_after()
    };
    let u = undo_write(&moved_write(), &base(), &moved_after(), &current);
    assert_eq!(
        u.write,
        Some(BulkWrite {
            bucket_id: Some("b1".into()),
            position: Some("0000000010".into()),
            ..w("t")
        })
    );
    assert_eq!(u.kept, vec!["status"]);
}

#[test]
fn undo_has_nothing_to_write_when_everything_changed_since() {
    let current = Task {
        bucket_id: "b3".into(),
        position: "0000000001".into(),
        status: TaskStatus::Todo,
        ..moved_after()
    };
    let u = undo_write(&moved_write(), &base(), &moved_after(), &current);
    assert_eq!(u.write, None);
    assert_eq!(u.kept, vec!["bucket_id", "position", "status"]);
}

#[test]
fn undo_puts_a_status_back_by_id_even_within_one_category() {
    let before = Task {
        status: TaskStatus::InProgress,
        status_id: Some("s-doing".into()),
        ..base()
    };
    let write = BulkWrite {
        status: Some(StatusKey::InProgress),
        status_id: Some("s-review".into()),
        ..w("t")
    };
    let saved = Task {
        status_id: Some("s-review".into()),
        ..before.to_owned_row()
    };
    let u = undo_write(&write, &before, &saved, &saved);
    assert_eq!(
        u.write,
        Some(BulkWrite {
            status: Some(StatusKey::InProgress),
            status_id: Some("s-doing".into()),
            ..w("t")
        })
    );
    assert!(u.kept.is_empty());
}

#[test]
fn undo_restores_a_cleared_parent_and_an_assignee() {
    let before = Task {
        parent_id: Some("p".into()),
        assignee_id: Some("u1".into()),
        ..base()
    };
    let write = BulkWrite {
        parent_id: Some(None),
        assignee_id: Some(None),
        ..w("t")
    };
    let saved = Task {
        parent_id: None,
        assignee_id: None,
        ..base()
    };
    assert_eq!(
        undo_write(&write, &before, &saved, &saved).write,
        Some(BulkWrite {
            parent_id: Some(Some("p".into())),
            assignee_id: Some(Some("u1".into())),
            ..w("t")
        })
    );
}

#[test]
fn drop_label_names_the_most_telling_change() {
    let n = names();
    let lbl = |write: BulkWrite| drop_label(&write, &n, None);
    assert_eq!(
        lbl(BulkWrite {
            bucket_id: Some("b2".into()),
            parent_id: Some(None),
            ..w("t")
        }),
        "Moved to Website"
    );
    assert_eq!(
        lbl(BulkWrite {
            status: Some(StatusKey::InProgress),
            position: Some("x".into()),
            ..w("t")
        }),
        "Moved to In progress"
    );
    assert_eq!(
        lbl(BulkWrite {
            status: Some(StatusKey::Archived),
            ..w("t")
        }),
        "Moved to Won’t do"
    );
    assert_eq!(
        lbl(BulkWrite {
            assignee_id: Some(Some("u1".into())),
            ..w("t")
        }),
        "Assigned to Sam"
    );
    assert_eq!(
        lbl(BulkWrite {
            assignee_id: Some(None),
            ..w("t")
        }),
        "Unassigned"
    );
    assert_eq!(
        lbl(BulkWrite {
            priority: Some(Some(PriorityLevel::High)),
            ..w("t")
        }),
        "Set to High priority"
    );
    assert_eq!(
        lbl(BulkWrite {
            priority: Some(None),
            ..w("t")
        }),
        "Priority cleared"
    );
    assert_eq!(
        lbl(BulkWrite {
            parent_id: Some(Some("p".into())),
            ..w("t")
        }),
        "Moved under “Plan launch”"
    );
    assert_eq!(
        lbl(BulkWrite {
            parent_id: Some(Some("p".into())),
            bucket_id: Some("b2".into()),
            ..w("t")
        }),
        "Moved under “Plan launch”"
    );
    assert_eq!(
        drop_label(
            &BulkWrite {
                parent_id: Some(None),
                ..w("t")
            },
            &n,
            Some("p")
        ),
        "Moved out of “Plan launch”"
    );
    assert_eq!(
        lbl(BulkWrite {
            position: Some("x".into()),
            ..w("t")
        }),
        "Moved"
    );
}
