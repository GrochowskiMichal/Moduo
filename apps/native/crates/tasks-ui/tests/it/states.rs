//! NT-15 contract: the List's loading, empty and truncated states (`task-view-states.tsx`
//! `TaskListSkeleton` :55-81, `TasksEmptyScope` :134, `view-empty-states.tsx`,
//! `truncation-notice.tsx` with `describeTruncation` in `lib/paged-select.ts`). The drawn
//! skeleton, empty state and strip wait for the drawing; their words and the body's state are here.
//!
//! The trap: "not loaded" is not "empty". Before the first answer the list says it is loading;
//! only a loaded place with no rows says it has none; a read cut at its ceiling is never silent.

use crate::list_support;

use std::sync::Arc;

use list_support::*;
use moduo_sync_kernel::collection::Truncation;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::ListBody;
use moduo_tasks_ui::states::{
    backlog_words, empty_words, no_match_description, truncation_text, LOADING,
};

#[test]
fn skeleton_empty_place_truncated_strip() {
    // Before the first answer: loading, never "No tasks".
    let mut t = ui_with(
        Snapshot {
            loaded: false,
            ..snapshot(Vec::new())
        }
        .indexed(),
        "b1",
    );
    assert_eq!(t.list.body(&t.ctx), ListBody::Skeleton);
    assert_eq!(LOADING, "Loading tasks");

    // Loaded, and the project has no tasks: name the place.
    t.set_snapshot(Arc::new(snapshot(Vec::new())));
    t.pick("b1");
    match t.list.body(&t.ctx) {
        ListBody::Empty { title, capture, .. } => {
            assert_eq!(empty_words(&title).0, "No tasks in Acme rebrand");
            assert!(capture, "an editor may add one");
        }
        b => panic!("the empty place, not {b:?}"),
    }
    assert_eq!(
        truncation_text(&t.ctx.snapshot.truncated),
        None,
        "nothing cut: no strip"
    );

    // A read cut at its ceiling: say what's shown; the rows still show.
    let cut = Snapshot {
        truncated: vec![Truncation {
            scope: "tasks".into(),
            shown: 5000,
            total: Some(6200),
        }],
        ..snapshot((0..3).map(task).collect())
    }
    .indexed();
    t.set_snapshot(Arc::new(cut));
    assert_eq!(
        truncation_text(&t.ctx.snapshot.truncated).as_deref(),
        Some("Showing 5,000 of 6,200 tasks. This workspace is bigger than one load \u{2014} the rest isn\u{2019}t on screen yet.")
    );
    assert_eq!(t.list.body(&t.ctx), ListBody::Rows);
    assert!(rows(&t).contains(&"t0".to_string()));
}

#[test]
fn upcoming_empty_and_a_viewers_empty_place() {
    assert_eq!(
        empty_words("Upcoming"),
        (
            "Nothing dated yet".into(),
            Some("Tasks with a due date or a work session show here, by day.")
        )
    );
    let mut t = ui(Vec::new(), "b1");
    t.set_can_edit(false);
    assert!(matches!(
        t.list.body(&t.ctx),
        ListBody::Empty { capture: false, .. }
    ));
}

#[test]
fn the_backlog_line_and_no_match_words() {
    assert_eq!(
        backlog_words(1, false),
        ("Backlog · 1".into(), "Backlog, 1 task, show".into())
    );
    assert_eq!(backlog_words(3, true).1, "Backlog, 3 tasks, hide");
    assert_eq!(no_match_description(0, 1), None);
    assert_eq!(
        no_match_description(2, 1).as_deref(),
        Some("2 hidden by the filter")
    );
    assert_eq!(
        no_match_description(2, 3).as_deref(),
        Some("2 hidden by 3 filters")
    );
}
