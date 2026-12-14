//! NT-13/NT-14 contract: a place as a list whose rows draw from facts kept per task
//! (`task-list-view.tsx`, `task-row.tsx`, `row-facts.ts`). The virtualisation case (10,000 rows,
//! only the visible ones built) and the drawn row's parts wait for the drawing.
//!
//! The trap: facts are kept per task while the task is the same; a changed task rebuilds its own
//! facts only.

use crate::list_support;

use std::collections::HashMap;
use std::sync::Arc;

use list_support::*;
use moduo_contracts::model::Task;
use moduo_tasks_ui::facts::Glyph;
use moduo_tasks_ui::row::{row_id, row_marks};

#[test]
fn a_row_shows_glyph_title_project_date_and_counts_from_its_facts() {
    let mut t1 = task(1);
    t1.title = "Write the brief".into();
    t1.due_date = Some(day(2026, 10, 9));
    let mut d = done(task(2));
    d.parent_id = Some("t1".into());
    let mut open = task(3);
    open.parent_id = Some("t1".into());
    let mut snap = snapshot(vec![t1, d, open]);
    snap.comment_counts = Arc::new(HashMap::from([("t1".to_string(), 3)]));
    snap.attachment_counts = Arc::new(HashMap::from([("t1".to_string(), 2)]));
    let t = ui_with(snap, "all");
    let facts = t.list.facts_of("t1").expect("facts for t1");
    assert_eq!(facts.glyph, Glyph::Todo);
    assert_eq!(facts.title, "Write the brief");
    // All groups by project: the header names it, the row doesn't (`showBucketPill`, NV-10).
    assert_eq!(facts.project.as_deref(), None);
    assert_eq!(facts.date.as_ref().map(|d| d.label.as_str()), Some("Today"));
    assert_eq!((facts.comments, facts.attachments), (3, 2));
    assert_eq!(facts.progress, Some((1, 2)));
    let labels: Vec<String> = row_marks(&facts).into_iter().map(|m| m.label).collect();
    assert_eq!(labels, ["2 files", "3 comments", "1 of 2 subtasks done"]);
    assert_eq!(row_id("t1"), "task-t1");
}

#[test]
fn a_changed_task_rebuilds_its_facts_only() {
    let tasks: Vec<Task> = (0..50).map(task).collect();
    let mut t = ui(tasks.iter().map(|t| t.to_owned_row()).collect(), "all");
    let before = t.list.facts_built();
    let mut next = tasks;
    next[7].title = "Renamed".into();
    t.set_snapshot(Arc::new(snapshot(next)));
    assert_eq!(
        t.list.facts_built() - before,
        1,
        "only the changed task's facts are rebuilt"
    );
    assert_eq!(t.list.facts_of("t7").unwrap().title, "Renamed");
}

/// NT-14: the Inbox, a project, My tasks and All list their rows; Today and Upcoming read their
/// own way.
#[test]
fn each_place_shows_its_rows() {
    let in_inbox = Task {
        bucket_id: "inbox-b".into(),
        ..task(1)
    };
    let mine = Task {
        assignee_id: Some("u1".into()),
        ..task(2)
    };
    let theirs = Task {
        assignee_id: Some("u2".into()),
        bucket_id: "b2".into(),
        ..task(3)
    };
    let snap = Arc::new(snapshot(vec![in_inbox, mine, theirs]));
    let place = |p: &str| -> Vec<String> {
        moduo_tasks_ui::list::place_tasks(&snap, p)
            .into_iter()
            .map(|t| t.id.clone())
            .collect()
    };
    assert_eq!(place("inbox"), ["t1"]);
    assert_eq!(place("b1"), ["t2"]);
    assert_eq!(place("b2"), ["t3"]);
    assert_eq!(place("mine"), ["t2"]);
    assert_eq!(
        place("all"),
        ["t2", "t3"],
        "All leaves the Inbox out (NV-20)"
    );
    assert!(place("today").is_empty() && place("upcoming").is_empty());

    let t = ui_with((*snap).clone(), "b2");
    assert_eq!(
        rows(&t),
        ["t3"],
        "the project's row is listed, another place's not"
    );
}
