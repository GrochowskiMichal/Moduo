//! NT-38 contract (AC8 its part): the Board's keys, one case each. React: `board-keys.ts`
//! (`boardKeyAction`, `moveInGrid` :71; ⌥⇧←/→ :31-34), `task-board-view.tsx` :861.
//!
//! The trap: ↑↓ stay inside a column, ←→ go to the nearest card of the next column that has cards;
//! ⌥⇧←/→ belong to the Board (its own key context), never Upcoming's day moves.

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

fn tasks() -> Vec<Task> {
    vec![
        card("t0", "a", "s-todo"),
        card("t1", "b", "s-todo"),
        card("t2", "c", "s-doing"),
        card("t3", "d", "s-done"),
    ]
}

fn cursor(seen: &Rc<RefCell<Seen>>) -> Option<String> {
    seen.borrow().cursor.clone()
}

#[gpui::test]
fn down_and_j_move_down_a_column(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t0", cx));
    press(cx, h, "j");
    assert_eq!(cursor(&seen).as_deref(), Some("t1"));
    press(cx, h, "down");
    assert_eq!(
        cursor(&seen).as_deref(),
        Some("t1"),
        "the column's end stays"
    );
}

#[gpui::test]
fn up_and_k_move_up_a_column(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t1", cx));
    press(cx, h, "k");
    assert_eq!(cursor(&seen).as_deref(), Some("t0"));
    press(cx, h, "up");
    assert_eq!(cursor(&seen).as_deref(), Some("t0"));
}

#[gpui::test]
fn right_and_left_go_to_the_nearest_card_of_the_next_column(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t1", cx));
    press(cx, h, "right");
    assert_eq!(cursor(&seen).as_deref(), Some("t2"));
    press(cx, h, "right");
    assert_eq!(cursor(&seen).as_deref(), Some("t3"));
    press(cx, h, "left");
    assert_eq!(cursor(&seen).as_deref(), Some("t2"));
}

#[gpui::test]
fn space_and_x_finish(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t2", cx));
    press(cx, h, "space");
    press(cx, h, "x");
    assert_eq!(
        seen.borrow().intents,
        vec![
            ListIntent::ToggleDone("t2".into()),
            ListIntent::ToggleDone("t2".into())
        ]
    );
}

#[gpui::test]
fn cmd_backspace_deletes(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t3", cx));
    press(cx, h, "cmd-backspace");
    assert_eq!(seen.borrow().intents, vec![ListIntent::Delete("t3".into())]);
}

#[gpui::test]
fn alt_shift_up_and_down_move_the_card_in_its_column(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t0", cx));
    press(cx, h, "alt-shift-down");
    let d = seen.borrow().drops.last().cloned().expect("a move");
    assert_eq!(d.task_id, "t0");
    let p = d.position.unwrap();
    assert!(p.as_str() > "b" && p.as_str() < "c", "after t1: {p}");
}

#[gpui::test]
fn alt_shift_left_and_right_move_the_card_to_the_next_column(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, tasks());
    act(cx, h, |w, cx| w.click("card-t0", cx));
    press(cx, h, "alt-shift-right");
    let d = seen.borrow().drops.last().cloned().expect("a move");
    assert_eq!(d.task_id, "t0");
    assert_eq!(d.status_id.as_deref(), Some("s-doing"));
    press(cx, h, "alt-shift-left");
    let d = seen.borrow().drops.last().cloned().unwrap();
    assert_eq!(
        d.status_id.as_deref(),
        Some("s-backlog"),
        "to the column before To do"
    );
}
