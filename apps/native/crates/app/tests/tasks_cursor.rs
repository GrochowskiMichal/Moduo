//! NT-15 (AC9, its part): the frame owns the one cursor. A place opens with its first row selected
//! (the backstop, `selection.ts` `backstopPick`); when the selected task leaves the List a
//! neighbour takes it; Esc's empty cursor stays empty while rows change; Focus keeps nothing.
//!
//! The trap: two owners (the List and the page) each falling back on their own, and flipping the
//! selection between them (React #185); here the List only reports, and `PlanState` decides.

use std::sync::Arc;

use moduo_app::tasks_frame::TasksFrame;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::{self, AppContext as _, Entity, TestAppContext};

fn bucket(id: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u1".into(),
        name: id.into(),
        is_system: system,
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

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: format!("Task {i}"),
        position: format!("{i:04}"),
        ..Task::default()
    }
}

fn loaded(ids: &[usize]) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        tasks: Arc::new(ids.iter().copied().map(task).collect()),
        buckets: Arc::new(vec![bucket("inbox", true), bucket("p1", false)]),
        ..Snapshot::default()
    })
}

fn frame(cx: &mut TestAppContext) -> Entity<TasksFrame> {
    cx.new(|cx| TasksFrame::new_in("u1", "w1", None, cx))
}

fn cursor(cx: &mut TestAppContext, f: &Entity<TasksFrame>) -> Option<String> {
    f.read_with(cx, |f, _| f.cursor().map(str::to_string))
}

#[gpui::test]
fn the_backstop_picks_the_first_row_then_a_neighbour(cx: &mut TestAppContext) {
    let f = frame(cx);
    f.update(cx, |f, cx| {
        f.set_snapshot(loaded(&[0, 1, 2, 3]), cx);
        f.pick("p1", cx);
    });
    assert_eq!(
        cursor(cx, &f).as_deref(),
        Some("t0"),
        "a place opens on its first row"
    );

    f.update(cx, |f, cx| f.select(Some("t2".into()), cx));
    f.update(cx, |f, cx| f.set_snapshot(loaded(&[0, 1, 3]), cx));
    assert_eq!(
        cursor(cx, &f).as_deref(),
        Some("t3"),
        "the row after the one that left"
    );
    f.update(cx, |f, cx| f.set_snapshot(loaded(&[0, 1]), cx));
    assert_eq!(
        cursor(cx, &f).as_deref(),
        Some("t1"),
        "else the row before it"
    );
    let drawn = f.read_with(cx, |f, cx| f.list().read(cx).cursor().map(str::to_string));
    assert_eq!(
        drawn.as_deref(),
        Some("t1"),
        "the List draws the owner's cursor"
    );

    // Esc cleared it: a change of rows doesn't fill it again.
    f.update(cx, |f, cx| f.select(None, cx));
    f.update(cx, |f, cx| f.set_snapshot(loaded(&[0]), cx));
    assert_eq!(cursor(cx, &f), None);

    // Focus keeps nothing selected: no backstop there.
    f.update(cx, |f, cx| f.pick("today", cx));
    assert_eq!(cursor(cx, &f), None);
}
