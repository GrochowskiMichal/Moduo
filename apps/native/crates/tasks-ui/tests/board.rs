//! NT-38 contract (AC15 its part): the Board shows a project's statuses as columns with their
//! counts, Backlog folded, optional lanes, and cards; a column of 400 cards builds only what is
//! visible. React: `task-board-view.tsx` (column :1195, lanes :1300), `board-columns.ts`.
//!
//! The traps: cards take facts and id callbacks, never the store; the Board's folds are its own
//! (`board_fold_key`), reported to the owner, never the List's.

#![allow(dead_code, unused_imports)]

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::display::{BoardGroupBy, BoardLanes};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::TaskBoard;
use moduo_tasks_ui::keys::*;
use moduo_tasks_ui::list::ListIntent;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, TestAppContext,
    Window,
};

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Website".into(),
        is_system: false,
        group: None,
        position: "a".into(),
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

fn status(id: &str, category: TaskStatusCategory, name: &str) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position: 0.0,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn statuses() -> Vec<ProjectStatus> {
    use TaskStatusCategory::*;
    vec![
        status("s-backlog", Backlog, "Backlog"),
        status("s-todo", Todo, "To do"),
        status("s-doing", InProgress, "Doing"),
        status("s-done", Done, "Done"),
    ]
}

fn card(id: &str, position: &str, status_id: &str) -> Task {
    let (status, category) = match status_id {
        "s-backlog" => (TaskStatus::Todo, TaskStatusCategory::Backlog),
        "s-doing" => (TaskStatus::InProgress, TaskStatusCategory::InProgress),
        "s-done" => (TaskStatus::Done, TaskStatusCategory::Done),
        _ => (TaskStatus::Todo, TaskStatusCategory::Todo),
    };
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Card {id}"),
        position: position.into(),
        status,
        status_id: Some(status_id.into()),
        status_category: Some(category),
        ..Task::default()
    }
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

struct Host {
    board: Entity<TaskBoard>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.board.clone())
    }
}

#[derive(Default)]
struct Seen {
    cursor: Option<String>,
    intents: Vec<ListIntent>,
    drops: Vec<BulkWrite>,
    folds: Vec<(String, bool)>,
}

fn mount(
    cx: &mut TestAppContext,
    tasks: Vec<Task>,
) -> (AnyWindowHandle, Entity<TaskBoard>, Rc<RefCell<Seen>>) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| {
        let p = format!("{KEY_CONTEXT} && !Input");
        let b = format!("{BOARD_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("j", CursorNext, Some(&p)),
            KeyBinding::new("down", CursorNext, Some(&p)),
            KeyBinding::new("k", CursorPrev, Some(&p)),
            KeyBinding::new("up", CursorPrev, Some(&p)),
            KeyBinding::new("right", ExpandRow, Some(&p)),
            KeyBinding::new("left", CollapseRow, Some(&p)),
            KeyBinding::new("space", ToggleDone, Some(&p)),
            KeyBinding::new("x", ToggleDone, Some(&p)),
            KeyBinding::new("cmd-backspace", DeleteTask, Some(&p)),
            KeyBinding::new("alt-shift-up", MoveUp, Some(&p)),
            KeyBinding::new("alt-shift-down", MoveDown, Some(&p)),
            KeyBinding::new("alt-shift-left", MoveLeft, Some(&b)),
            KeyBinding::new("alt-shift-right", MoveRight, Some(&b)),
        ]);
    });
    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("p1")]),
        statuses: Arc::new(statuses()),
        ..Snapshot::default()
    });
    let window = cx.add_window(move |_, cx| {
        let board = cx.new(|cx| {
            let mut b = TaskBoard::new(snap, clock());
            b.set_place("p1", cx);
            b
        });
        Host { board }
    });
    let host = window.root(cx).unwrap();
    let board = cx.update(|cx| host.read(cx).board.clone());
    let seen: Rc<RefCell<Seen>> = Rc::default();
    let (a, b, c, d) = (seen.clone(), seen.clone(), seen.clone(), seen.clone());
    let bb = board.clone();
    board.update(cx, |board, _| {
        board.on_cursor(move |id, _, cx| {
            a.borrow_mut().cursor = id.clone();
            bb.update(cx, |b, cx| b.set_cursor(id, cx));
        });
        board.on_intent(move |i, _, _| b.borrow_mut().intents.push(i));
        board.on_drop(move |w, _, _| c.borrow_mut().drops.push(w));
        board.on_fold(move |k, f, _, _| d.borrow_mut().folds.push((k, f)));
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), board, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
}

fn visible(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some_and(|n| n.visible())
    })
    .unwrap()
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn columns_lanes_counts_and_folds(cx: &mut TestAppContext) {
    let tasks = vec![
        card("tb", "a", "s-backlog"),
        card("t0", "b", "s-todo"),
        card("t1", "c", "s-todo"),
        card("t2", "d", "s-doing"),
    ];
    let (h, board, seen) = mount(cx, tasks);
    for (col, name) in [
        ("col-s-todo", "To do"),
        ("col-s-doing", "Doing"),
        ("col-s-done", "Done"),
    ] {
        let l = label(cx, h, col).unwrap_or_default();
        assert!(l.starts_with(name), "{col}: {l}");
    }
    assert!(visible(cx, h, "card-t0") && visible(cx, h, "card-t1") && visible(cx, h, "card-t2"));
    assert!(label(cx, h, "col-s-todo-count").as_deref() == Some("2"));
    // Backlog starts folded: its card hides until the column opens; the fold goes to the owner.
    assert!(!visible(cx, h, "card-tb"), "Backlog starts folded");
    act(cx, h, |w, cx| w.click("col-s-backlog-toggle", cx));
    assert!(visible(cx, h, "card-tb"));
    assert_eq!(
        seen.borrow().folds.last().cloned(),
        Some(("s-backlog".to_string(), false))
    );

    // Lanes by priority: one lane per value in use.
    board.update(cx, |b, cx| {
        let mut tasks: Vec<Task> = vec![card("t0", "b", "s-todo"), card("t1", "c", "s-todo")];
        tasks[0].priority = Some(PriorityLevel::High);
        let snap = Arc::new(Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            tasks: Arc::new(tasks),
            buckets: Arc::new(vec![bucket("p1")]),
            statuses: Arc::new(statuses()),
            ..Snapshot::default()
        });
        b.set_snapshot(snap, cx);
        b.set_display(BoardGroupBy::Status, BoardLanes::Priority, cx);
    });
    cx.run_until_parked();
    assert!(visible(cx, h, "lane-high"), "a lane for High");
    assert!(visible(cx, h, "lane-unset"), "and one for no priority");
    let _ = HashMap::<String, bool>::new();
}

#[gpui::test]
fn a_column_with_400_cards_builds_only_what_is_visible(cx: &mut TestAppContext) {
    let tasks: Vec<Task> = (0..400)
        .map(|i| card(&format!("t{i}"), &format!("{i:05}"), "s-todo"))
        .collect();
    let (h, board, _) = mount(cx, tasks);
    assert!(visible(cx, h, "card-t0"));
    let built = board.read_with(cx, |b, _| b.cards_built());
    assert!(built < 120, "built {built} of 400 cards");
}

fn bounds(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    id: &str,
) -> Option<gpui::Bounds<gpui::Pixels>> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).filter(|n| n.visible()).map(|n| n.bounds())
    })
    .unwrap()
}

/// NT-58 (AC8 its part): the cursor's card scrolls into its column's view as the List's row does,
/// and a wheel scroll the person makes afterwards is not pulled back to the cursor.
#[gpui::test]
fn two_hundred_down_presses_keep_the_cursors_card_on_screen(cx: &mut TestAppContext) {
    let tasks: Vec<Task> = (0..400)
        .map(|i| card(&format!("t{i}"), &format!("{i:05}"), "s-todo"))
        .collect();
    let (h, _board, seen) = mount(cx, tasks);
    let stack = "colcell-s-todo-stack";
    act(cx, h, |w, cx| w.click("card-t0", cx));
    assert_eq!(seen.borrow().cursor.as_deref(), Some("t0"));
    for i in 1..=200 {
        press(cx, h, "down");
        let want = format!("t{i}");
        assert_eq!(seen.borrow().cursor.as_deref(), Some(want.as_str()));
        let view = bounds(cx, h, stack).expect("the column's view");
        let card = bounds(cx, h, &format!("card-{want}"))
            .unwrap_or_else(|| panic!("press {i}: the cursor's card {want} is not on screen"));
        assert!(
            card.top() >= view.top() - px(1.) && card.bottom() <= view.bottom() + px(1.),
            "press {i}: card {want} at {:?} is outside the column's view {:?}",
            card,
            view
        );
    }
    assert!(
        bounds(cx, h, "card-t0").is_none(),
        "the column scrolled down with the cursor"
    );

    // A wheel scroll back to the top stays there: the follow happens per cursor move, not per frame.
    act(cx, h, |w, cx| {
        w.scroll(
            stack,
            gpui::ScrollDelta::Pixels(gpui::point(px(0.), px(1_000_000.))),
            cx,
        )
    });
    for _ in 0..3 {
        act(cx, h, |_, _| {});
    }
    assert!(
        bounds(cx, h, "card-t0").is_some(),
        "the wheel took the column to the top"
    );
    assert!(
        bounds(cx, h, "card-t200").is_none(),
        "and the cursor's card did not pull it back"
    );
}
