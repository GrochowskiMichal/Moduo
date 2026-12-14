//! NV-20 round 2 contract tests (specs/native-visual-parity.md): All's project headers follow the
//! sidebar's area order and name the area beside the count (`allGroupSub`), and a row's quiet
//! counts read in the order they give way in (React's `COUNTS_FROM_END`, MOD-138). The narrow
//! row's measured title floor (`TITLE_FLOOR_CHARS`) and which count is hidden wait for the drawing.

use crate::list_support;

use std::sync::Arc;

use list_support::*;
use moduo_contracts::model::{Area, Task};
use moduo_tasks_ui::row::row_marks;

fn area(id: &str, name: &str, position: f64) -> Area {
    Area {
        id: id.into(),
        workspace_id: "w".into(),
        name: name.into(),
        color: None,
        position,
        shared: false,
        created_by: None,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

#[test]
fn all_groups_follow_the_areas_and_name_them() {
    let mut website = bucket("b1", "Website");
    website.area_id = Some(Some("product".into()));
    let mut finance = bucket("b2", "Finance");
    finance.area_id = Some(Some("ops".into()));
    finance.position = "0".into();
    let on = |b: &str, i: usize| Task {
        bucket_id: b.into(),
        ..task(i)
    };
    let mut snap = snapshot(vec![on("b2", 1), on("b1", 2)]);
    snap.buckets = Arc::new(vec![finance, website]);
    snap.areas = Arc::new(vec![
        area("product", "Product", 1.0),
        area("ops", "Operations", 2.0),
    ]);
    let t = ui_with(snap, "all");
    assert_eq!(
        t.list.group_keys(),
        ["b1", "b2"],
        "Product's projects before Operations', whatever the projects' own order"
    );
    assert_eq!(t.list.header_sub("b1"), Some("· Product"));
    assert_eq!(t.list.header_sub("b2"), Some("· Operations"));
    assert!(t.list.header_shows_count("b1"), "the count stays");
}

#[test]
fn a_rows_counts_read_in_their_fixed_order() {
    let parent = Task {
        title: "Redesign the pricing page for the spring launch".into(),
        recurrence: Some(serde_json::json!({ "freq": "weekly" })),
        ..task(1)
    };
    let mut all = vec![parent];
    all.extend((2..5).map(|i| Task {
        parent_id: Some("t1".into()),
        ..task(i)
    }));
    let t = ui(all, "b1");
    let facts = t.list.facts_of("t1").unwrap();
    let ids: Vec<String> = row_marks(&facts).into_iter().map(|m| m.id).collect();
    // Repeats comes last, so it stays longest; the subtask count before it gives way first.
    assert_eq!(ids, ["task-t1-subtasks", "task-t1-repeats"]);
}
