//! The full page (old `tests/full_page_layout.rs`, the full-page part of `misc.rs`).
//! Layout checks (the page drops the title row, header bounds) wait for the Rune drawing.

use crate::detail_support;

use detail_support::*;
use moduo_tasks_ui::full_page::place_title;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::UiRequest;

fn paged() -> moduo_tasks_ui::TasksUi {
    let mut t = mount(snapshot(vec![task(1), task(2), task(3)]));
    t.act(|t| t.out.request(UiRequest::OpenPage("t2".into())));
    t.page
        .set_order(vec!["t1".into(), "t2".into(), "t3".into()]);
    t
}

#[test]
fn the_page_opens_on_its_task_with_its_position() {
    let t = paged();
    assert!(t.page.is_open());
    assert_eq!(t.page.task.as_deref(), Some("t2"));
    assert_eq!(t.page.position_label().as_deref(), Some("2 of 3"));
    assert!(
        t.page.back_label.starts_with("List · "),
        "{}",
        t.page.back_label
    );
}

#[test]
fn j_and_k_walk_the_view() {
    let mut t = paged();
    t.page
        .set_order(vec!["t1".into(), "t2".into(), "t3".into()]);
    assert!(t.key(TaskKey::PageNext));
    assert_eq!(t.page.task.as_deref(), Some("t3"));
    assert_eq!(t.cursor(), Some("t3"));
    t.page
        .set_order(vec!["t1".into(), "t2".into(), "t3".into()]);
    t.key(TaskKey::PageNext);
    assert_eq!(t.page.task.as_deref(), Some("t3"), "↓ stops at the last");
    t.key(TaskKey::PagePrev);
    t.page
        .set_order(vec!["t1".into(), "t2".into(), "t3".into()]);
    t.key(TaskKey::PagePrev);
    assert_eq!(t.page.task.as_deref(), Some("t1"));
    assert_eq!(t.page.neighbour(-1), None, "↑ stops at the first");
}

#[test]
fn escape_goes_back() {
    let mut t = paged();
    assert!(t.key(TaskKey::ClosePage));
    assert!(!t.page.is_open());
    assert!(!t.key(TaskKey::ClosePage), "a closed page takes no keys");
}

#[test]
fn the_page_closes_when_its_task_goes() {
    let mut t = paged();
    t.act(|t| t.set_snapshot(std::sync::Arc::new(snapshot(vec![task(1), task(3)]))));
    assert!(!t.page.is_open());
}

#[test]
fn the_place_names_the_back_button() {
    let s = snapshot(vec![]);
    assert_eq!(place_title("b1", "b1", &s), "Acme rebrand");
    assert_eq!(place_title("inbox", "inbox", &s), "Inbox");
    assert_eq!(place_title("mine", "mine", &s), "My tasks");
    assert_eq!(place_title("x", "nowhere", &s), "Tasks");
}
