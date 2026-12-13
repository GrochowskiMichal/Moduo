//! The detail pane's model (old `tests/detail.rs`, `detail_top.rs`, `detail_followup.rs`).
//! Drawing-only checks (bounds, icons, hover, the "+N" fit) wait for the Rune drawing.

use crate::detail_support;

use detail_support::*;
use moduo_tasks_ui::detail::{DetailMenu, Shown};
use moduo_tasks_ui::intent::HeaderIntent;
use moduo_tasks_ui::{TasksIntent, UiRequest};

#[test]
fn the_pane_follows_the_cursor() {
    let mut t = mount(snapshot(vec![task(1), task(2)]));
    open(&mut t, "t1");
    assert_eq!(t.detail.shown(&t.ctx), Shown::Task("t1".into()));
    let top = t.detail.top(&t.ctx).expect("the top");
    assert_eq!(top.title, "Task number 1");
    open(&mut t, "t2");
    assert_eq!(t.detail.top(&t.ctx).unwrap().title, "Task number 2");
}

#[test]
fn the_values_name_themselves() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    assert_eq!(label(&t, "detail-status").as_deref(), Some("Status: To do"));
    assert_eq!(
        label(&t, "detail-assignee").as_deref(),
        Some("Assignee: Unassigned")
    );
    assert!(label(&t, "detail-project")
        .unwrap_or_default()
        .contains("Acme rebrand"));
}

#[test]
fn an_empty_selection_shows_the_hint() {
    let t = mount(snapshot(vec![task(1)]));
    assert_eq!(t.detail.shown(&t.ctx), Shown::Nothing);
    assert!(t.detail.top(&t.ctx).is_none());
}

#[test]
fn a_task_out_of_reach_is_loading_then_private() {
    let mut s = snapshot(vec![task(1)]);
    s.rest_loaded = false;
    let mut t = mount(s);
    open(&mut t, "t9");
    assert_eq!(t.detail.shown(&t.ctx), Shown::Loading);
    // Once everything is read, a task still out of reach is private. (In the app the plan drops a
    // cursor that is in no row; a deep link holds it, so read the pane's own state here.)
    let mut loaded = t.ctx.clone();
    *loaded.snapshot = std::sync::Arc::new(snapshot(vec![task(1)]));
    assert_eq!(t.detail.shown(&loaded), Shown::Private);
}

#[test]
fn several_selected_show_the_bulk_panel() {
    let mut t = mount(snapshot(vec![task(1), task(2)]));
    t.detail.set_selection(vec!["t1".into(), "t2".into()]);
    assert_eq!(t.detail.shown(&t.ctx), Shown::Bulk);
}

#[test]
fn the_quiet_line_offers_what_is_not_set() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    let quiet = t.detail.top(&t.ctx).unwrap().quiet_label().unwrap();
    assert!(quiet.starts_with("Add property: "), "{quiet}");
    assert!(quiet.contains("Energy"), "{quiet}");
}

#[test]
fn a_status_pick_saves() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    t.take_intents();
    pick(&mut t, DetailMenu::Status, "status-in_progress");
    let e = edits(&mut t);
    assert_eq!(e.len(), 1, "{e:?}");
    assert!(format!("{e:?}").contains("t1"));
}

#[test]
fn a_priority_pick_saves() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    t.take_intents();
    let m = menu(&t, DetailMenu::Priority);
    let first = m.labels().len();
    assert!(first > 1, "{:?}", m.labels());
    pick(&mut t, DetailMenu::Priority, "priority-high");
    assert_eq!(edits(&mut t).len(), 1);
}

#[test]
fn a_viewer_gets_no_menus_but_their_reminders() {
    let mut t = mount(snapshot(vec![task(1)]));
    t.set_can_edit(false);
    open(&mut t, "t1");
    assert!(menu(&t, DetailMenu::Status).labels().is_empty());
    assert!(menu(&t, DetailMenu::Priority).labels().is_empty());
    assert!(!menu(&t, DetailMenu::AddReminder).labels().is_empty());
}

#[test]
fn the_header_opens_the_page_and_tracks_time() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    t.act(|t| {
        t.detail.header(
            HeaderIntent::OpenPage { id: "t1".into() },
            &t.ctx,
            &mut t.out,
        )
    });
    assert!(t.page.is_open());
    t.act(|t| t.detail.header(HeaderIntent::ClosePage, &t.ctx, &mut t.out));
    assert!(!t.page.is_open());
    let mut out = moduo_tasks_ui::Out::default();
    t.detail.header(
        HeaderIntent::TrackTime { id: "t1".into() },
        &t.ctx,
        &mut out,
    );
    assert!(matches!(
        out.requests.as_slice(),
        [UiRequest::TrackTime(id)] if id == "t1"
    ));
}

#[test]
fn opening_a_task_asks_for_its_thread() {
    let mut t = mount(snapshot(vec![task(1)]));
    open(&mut t, "t1");
    let asked = t
        .take_intents()
        .into_iter()
        .any(|i| matches!(i, TasksIntent::FeedRequest { ref id, .. } if id == "t1"));
    assert!(asked);
}
