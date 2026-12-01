//! NT-32 contract (AC13 its part): dragging a List row reorders it (pointer left of the subtask
//! indent) or nests it under another row (right of it), in manual order only; Esc cancels; the list
//! scrolls near its edges; a sorted list shows the sorted note and refuses the reorder. React:
//! `dnd/drop-mode.ts`, `ui/dnd/task-dnd.tsx`, `task-list-view.tsx` :1542-1565.
//!
//! The trap: the hover is resolved from the raw pointer against the rows' rects measured now, on
//! every move and again at the drop, never from accumulated deltas.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_core::display::{tasks_display_base, TasksDisplay};
use moduo_tasks_core::order::TaskOrder;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{ClearCursor, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::{TestEventExt as _, TestWindowExt as _};
use moduo_ui::gpui::{
    self, div, point, prelude::*, px, AnyWindowHandle, Bounds, Context, Entity, KeyBinding,
    MouseButton, Pixels, TestAppContext, Window,
};

fn bucket(id: &str, name: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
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

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task number {i}"),
        position: format!("{i:010}"),
        ..Task::default()
    }
}

fn snapshot(n: usize) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new((0..n).map(task).collect()),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
    })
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
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(600.)).child(self.list.clone())
    }
}

type Drops = Rc<RefCell<Vec<BulkWrite>>>;

fn mount(cx: &mut TestAppContext, n: usize) -> (AnyWindowHandle, Entity<Host>, Drops) {
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([KeyBinding::new("escape", ClearCursor, Some(&p))]);
    });
    let snap = snapshot(n);
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap, clock());
            l.set_place("b1", cx);
            l
        });
        Host { list }
    });
    let host = window.root(cx).unwrap();
    let drops: Drops = Rc::default();
    let d = drops.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_drop(move |write, _, _| d.borrow_mut().push(write))
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host, drops)
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Bounds<Pixels> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds()
    })
    .unwrap()
}

fn exists(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some_and(|n| n.visible())
    })
    .unwrap()
}

fn down(cx: &mut TestAppContext, h: AnyWindowHandle, at: gpui::Point<Pixels>) {
    cx.update_window(h, |_, w, cx| w.pointer_down(at, MouseButton::Left, cx))
        .unwrap();
    cx.run_until_parked();
}

fn drag_to(cx: &mut TestAppContext, h: AnyWindowHandle, at: gpui::Point<Pixels>) {
    cx.update_window(h, |_, w, cx| {
        w.pointer_move(at, Some(MouseButton::Left), cx)
    })
    .unwrap();
    cx.run_until_parked();
}

fn up(cx: &mut TestAppContext, h: AnyWindowHandle, at: gpui::Point<Pixels>) {
    cx.update_window(h, |_, w, cx| w.pointer_up(at, MouseButton::Left, cx))
        .unwrap();
    cx.run_until_parked();
}

/// A point in a row: `dx` from its left edge, `fy` of its height down.
fn in_row(b: Bounds<Pixels>, dx: f32, fy: f32) -> gpui::Point<Pixels> {
    point(b.origin.x + px(dx), b.origin.y + b.size.height * fy)
}

/// Press on `from` and move in steps to `to` (past the threshold), button held.
fn drag_steps(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    from: gpui::Point<Pixels>,
    to: gpui::Point<Pixels>,
) {
    down(cx, h, from);
    for step in 1..=6 {
        let f = step as f32 / 6.;
        drag_to(
            cx,
            h,
            point(from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f),
        );
    }
}

#[gpui::test]
fn a_drag_left_of_the_indent_reorders_right_of_it_nests(cx: &mut TestAppContext) {
    let (h, _host, drops) = mount(cx, 6);
    let t0 = bounds(cx, h, "task-t0");
    let t2 = bounds(cx, h, "task-t2");
    // Left of the indent, the lower half of t2: after t2, before t3.
    let to = in_row(t2, 10., 0.75);
    drag_steps(cx, h, in_row(t0, 200., 0.5), to);
    assert!(
        exists(cx, h, "drag-line"),
        "the insertion line shows while dragging"
    );
    up(cx, h, to);
    let got = drops.borrow().clone();
    assert_eq!(got.len(), 1, "one drop: {got:?}");
    let pos = got[0]
        .position
        .clone()
        .expect("a reorder writes a position");
    assert_eq!(got[0].task_id, "t0");
    assert!(
        pos.as_str() > "0000000002" && pos.as_str() < "0000000003",
        "{pos}"
    );
    assert_eq!(got[0].parent_id, None);

    // Right of the indent on t1: t4 becomes its subtask.
    let t4 = bounds(cx, h, "task-t4");
    let t1 = bounds(cx, h, "task-t1");
    let to = in_row(t1, 120., 0.5);
    drag_steps(cx, h, in_row(t4, 200., 0.5), to);
    assert!(exists(cx, h, "drag-nest"), "the nest preview shows");
    up(cx, h, to);
    let got = drops.borrow().clone();
    assert_eq!(got.len(), 2);
    assert_eq!(got[1].task_id, "t4");
    assert_eq!(got[1].parent_id, Some(Some("t1".to_string())));
}

#[gpui::test]
fn esc_cancels_and_nothing_moves(cx: &mut TestAppContext) {
    let (h, _host, drops) = mount(cx, 6);
    let t0 = bounds(cx, h, "task-t0");
    let t3 = bounds(cx, h, "task-t3");
    let to = in_row(t3, 10., 0.75);
    drag_steps(cx, h, in_row(t0, 200., 0.5), to);
    assert!(exists(cx, h, "drag-line"));
    cx.update_window(h, |_, w, cx| w.press("escape", cx))
        .unwrap();
    cx.run_until_parked();
    assert!(!exists(cx, h, "drag-line"), "Esc takes the line away");
    up(cx, h, to);
    assert!(drops.borrow().is_empty(), "nothing moved");
}

#[gpui::test]
fn the_list_scrolls_near_its_edges(cx: &mut TestAppContext) {
    let (h, _host, _drops) = mount(cx, 200);
    let t0 = bounds(cx, h, "task-t0");
    let list = bounds(cx, h, "task-list-keys");
    let edge = point(
        t0.origin.x + px(10.),
        list.origin.y + list.size.height - px(2.),
    );
    drag_steps(cx, h, in_row(t0, 200., 0.5), edge);
    for _ in 0..40 {
        drag_to(cx, h, edge);
        cx.executor()
            .advance_clock(std::time::Duration::from_millis(16));
        cx.run_until_parked();
    }
    let top = cx
        .update_window(h, |_, w, cx| {
            w.render_frame(cx);
            w.try_find("task-t1").is_some_and(|n| n.visible())
        })
        .unwrap();
    assert!(
        !top,
        "the list scrolled down while the pointer sat at its bottom edge"
    );
    up(cx, h, edge);
}

#[gpui::test]
fn a_sorted_list_shows_the_note_and_refuses(cx: &mut TestAppContext) {
    let (h, host, drops) = mount(cx, 6);
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, cx| {
            let display = TasksDisplay {
                order: TaskOrder::Title,
                ..tasks_display_base()
            };
            l.set_display("b1", display, cx)
        });
    });
    cx.run_until_parked();
    let t0 = bounds(cx, h, "task-t0");
    let t3 = bounds(cx, h, "task-t3");
    let to = in_row(t3, 10., 0.25);
    drag_steps(cx, h, in_row(t0, 200., 0.5), to);
    assert!(
        exists(cx, h, "drag-sorted-note"),
        "the sorted note takes the line's place"
    );
    assert!(!exists(cx, h, "drag-line"));
    up(cx, h, to);
    assert!(
        drops.borrow().is_empty(),
        "a sorted list refuses the reorder"
    );
}

// ── NT-33: cross-group, rail and multi drag (AC13) ──────────────────────────
// React: `dnd/rail-drop.ts`, `dnd/multi-drop.ts`, `list-keys.ts` :93-96, `row-keys.ts` :123. One collision order
// for the page: rail rows by the pointer first, then the view's own rows.

use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::drops::RailDropAction;
use moduo_tasks_core::GroupBy;
use moduo_tasks_ui::keys::{MoveDown, MoveUp};
use moduo_tasks_ui::rail::{rail, RailModel};

struct RailHost {
    list: Entity<TaskList>,
    model: RailModel,
}

impl Render for RailHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .w(px(1200.))
            .h(px(600.))
            .child(
                div()
                    .w(px(260.))
                    .h_full()
                    .child(rail(&self.model, "b1", Rc::new(|_, _, _| {}))),
            )
            .child(div().w(px(900.)).h_full().child(self.list.clone()))
    }
}

#[derive(Default)]
struct Seen {
    drops: Vec<BulkWrite>,
    rail: Vec<RailDropAction>,
    many: Vec<(Vec<BulkWrite>, String)>,
}

fn snapshot_with(tasks: Vec<Task>) -> Arc<Snapshot> {
    let mut inbox = bucket("inbox", "Inbox");
    inbox.is_system = true;
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![
            inbox,
            bucket("b1", "Acme rebrand"),
            bucket("b2", "Website"),
        ]),
        ..Snapshot::default()
    })
}

fn mount_rail(
    cx: &mut TestAppContext,
    tasks: Vec<Task>,
) -> (AnyWindowHandle, Entity<RailHost>, Rc<RefCell<Seen>>) {
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("escape", ClearCursor, Some(&p)),
            KeyBinding::new("alt-shift-up", MoveUp, Some(&p)),
            KeyBinding::new("alt-shift-down", MoveDown, Some(&p)),
        ]);
    });
    let snap = snapshot_with(tasks);
    let model = RailModel::of(&snap);
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap, clock());
            l.set_place("b1", cx);
            l
        });
        RailHost { list, model }
    });
    let host = window.root(cx).unwrap();
    let seen: Rc<RefCell<Seen>> = Rc::default();
    let (a, b, c, h2) = (seen.clone(), seen.clone(), seen.clone(), host.clone());
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_drop(move |write, _, _| a.borrow_mut().drops.push(write));
            l.on_rail_drop(move |act, _, _| b.borrow_mut().rail.push(act));
            l.on_drop_many(move |writes, label, _, _| c.borrow_mut().many.push((writes, label)));
            l.on_cursor(move |id, _, cx| {
                h2.update(cx, |h, cx| h.list.update(cx, |l, cx| l.set_cursor(id, cx)));
            });
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host, seen)
}

#[gpui::test]
fn cross_group_rail_multi(cx: &mut TestAppContext) {
    let mut tasks: Vec<Task> = (0..6).map(task).collect();
    for (i, t) in tasks.iter_mut().enumerate() {
        t.priority = Some(if i < 3 {
            PriorityLevel::High
        } else {
            PriorityLevel::Low
        });
    }
    let (h, host, seen) = mount_rail(cx, tasks);

    // A rail project row: the task moves there.
    let t1 = bounds(cx, h, "task-t1");
    let to = in_row(bounds(cx, h, "rail-b2"), 20., 0.5);
    drag_steps(cx, h, in_row(t1, 200., 0.5), to);
    up(cx, h, to);
    assert_eq!(
        seen.borrow().rail,
        vec![RailDropAction::Move {
            task_id: "t1".into(),
            bucket_id: "b2".into()
        }]
    );
    assert!(
        seen.borrow().drops.is_empty(),
        "the rail took it, not the row under it"
    );

    // A whole selection drags as one change.
    act_click_mod(cx, h, "task-t2");
    let t0 = bounds(cx, h, "task-t0");
    let t5 = bounds(cx, h, "task-t5");
    let to = in_row(t5, 10., 0.75);
    // t0 is the cursor (pressed first), t2 joined by ⌘-click.
    drag_steps(cx, h, in_row(t0, 200., 0.5), to);
    up(cx, h, to);
    let many = seen.borrow().many.clone();
    assert_eq!(many.len(), 1, "one change for the selection: {many:?}");
    let moved: Vec<&str> = many[0].0.iter().map(|w| w.task_id.as_str()).collect();
    assert_eq!(moved, vec!["t0", "t2"]);

    // Grouped by priority: a row dropped into the Low group takes Low.
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, cx| {
            let display = TasksDisplay {
                group: GroupBy::Priority,
                ..tasks_display_base()
            };
            l.set_display("b1", display, cx)
        });
    });
    cx.run_until_parked();
    press_escape(cx, h);
    let t4 = bounds(cx, h, "task-t4");
    let t0 = bounds(cx, h, "task-t0");
    let to = in_row(t4, 10., 0.75);
    drag_steps(cx, h, in_row(t0, 200., 0.5), to);
    up(cx, h, to);
    let last = seen.borrow().drops.last().cloned().expect("a drop");
    assert_eq!(last.task_id, "t0");
    assert_eq!(last.priority, Some(Some(PriorityLevel::Low)));
}

fn act_click_mod(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) {
    cx.update_window(h, |_, w, cx| w.click("task-t0", cx))
        .unwrap();
    cx.run_until_parked();
    cx.update_window(h, |_, w, cx| {
        w.click_with_modifiers(
            id,
            gpui::Modifiers {
                platform: true,
                ..Default::default()
            },
            cx,
        );
    })
    .unwrap();
    cx.run_until_parked();
}

fn press_escape(cx: &mut TestAppContext, h: AnyWindowHandle) {
    cx.update_window(h, |_, w, cx| w.press("escape", cx))
        .unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn alt_shift_arrows_step_the_position(cx: &mut TestAppContext) {
    let (h, _host, seen) = mount_rail(cx, (0..6).map(task).collect());
    cx.update_window(h, |_, w, cx| w.click("task-t2", cx))
        .unwrap();
    cx.run_until_parked();
    cx.update_window(h, |_, w, cx| w.press("alt-shift-down", cx))
        .unwrap();
    cx.run_until_parked();
    let d = seen.borrow().drops.last().cloned().expect("a move");
    let pos = d.position.unwrap();
    assert_eq!(d.task_id, "t2");
    assert!(
        pos.as_str() > "0000000003" && pos.as_str() < "0000000004",
        "{pos}"
    );
    cx.update_window(h, |_, w, cx| w.press("alt-shift-up", cx))
        .unwrap();
    cx.run_until_parked();
    let u = seen.borrow().drops.last().cloned().unwrap();
    let pos = u.position.unwrap();
    assert!(
        pos.as_str() > "0000000000" && pos.as_str() < "0000000001",
        "{pos}"
    );
}

#[gpui::test]
fn a_drop_on_inbox_does_nothing_and_is_swallowed(cx: &mut TestAppContext) {
    let (h, _host, seen) = mount_rail(cx, (0..6).map(task).collect());
    let t1 = bounds(cx, h, "task-t1");
    let to = in_row(bounds(cx, h, "rail-inbox"), 20., 0.5);
    drag_steps(cx, h, in_row(t1, 200., 0.5), to);
    up(cx, h, to);
    let s = seen.borrow();
    assert!(s.rail.is_empty() && s.drops.is_empty() && s.many.is_empty());
}

// ── NT-39: Board drag (AC13 its part) ───────────────────────────────────────
// React: `dnd/board-drop.ts`, `task-board-view.tsx` :740, :820, :1218, :1422. A card dropped into
// another column takes the column's field, into another lane the lane's; an area column takes
// nothing; a reorder inside a cell only in manual order.

mod board_drag {
    use super::*;
    use moduo_contracts::model::ProjectStatus;
    use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
    use moduo_tasks_core::display::{BoardGroupBy, BoardLanes};
    use moduo_tasks_ui::board::TaskBoard;

    fn status(id: &str, category: TaskStatusCategory, name: &str) -> ProjectStatus {
        ProjectStatus {
            id: id.into(),
            workspace_id: "w".into(),
            project_id: Some("b1".into()),
            category,
            name: name.into(),
            position: 0.0,
            hidden: false,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    fn card(id: &str, position: &str, status_id: &str) -> Task {
        let category = match status_id {
            "s-doing" => TaskStatusCategory::InProgress,
            _ => TaskStatusCategory::Todo,
        };
        Task {
            id: id.into(),
            workspace_id: "w".into(),
            bucket_id: "b1".into(),
            title: format!("Card {id}"),
            position: position.into(),
            status: if category == TaskStatusCategory::InProgress {
                TaskStatus::InProgress
            } else {
                TaskStatus::Todo
            },
            status_id: Some(status_id.into()),
            status_category: Some(category),
            ..Task::default()
        }
    }

    struct BoardHost {
        board: Entity<TaskBoard>,
    }

    impl Render for BoardHost {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().w(px(1400.)).h(px(800.)).child(self.board.clone())
        }
    }

    fn mount_board(
        cx: &mut TestAppContext,
        tasks: Vec<Task>,
        place: &'static str,
    ) -> (AnyWindowHandle, Entity<TaskBoard>, Drops) {
        cx.update(moduo_ui::init);
        let mut area_bucket = bucket("b2", "Studio");
        area_bucket.area_id = Some(Some("a1".into()));
        let snap = Arc::new(Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            tasks: Arc::new(tasks),
            buckets: Arc::new(vec![bucket("b1", "Acme rebrand"), area_bucket]),
            statuses: Arc::new(vec![
                status("s-todo", TaskStatusCategory::Todo, "To do"),
                status("s-doing", TaskStatusCategory::InProgress, "Doing"),
                status("s-done", TaskStatusCategory::Done, "Done"),
            ]),
            ..Snapshot::default()
        });
        let window = cx.add_window(move |_, cx| {
            let board = cx.new(|cx| {
                let mut b = TaskBoard::new(snap, clock());
                b.set_place(place, cx);
                b
            });
            BoardHost { board }
        });
        let host = window.root(cx).unwrap();
        let board = cx.update(|cx| host.read(cx).board.clone());
        let drops: Drops = Rc::default();
        let d = drops.clone();
        board.update(cx, |b, _| b.on_drop(move |w, _, _| d.borrow_mut().push(w)));
        window.update(cx, |_, w, _| w.activate_window()).unwrap();
        cx.run_until_parked();
        (window.into(), board, drops)
    }

    fn drag_between(
        cx: &mut TestAppContext,
        h: AnyWindowHandle,
        from: &str,
        to: gpui::Point<Pixels>,
    ) {
        let f = bounds(cx, h, from);
        let start = in_row(f, 20., 0.5);
        drag_steps(cx, h, start, to);
        up(cx, h, to);
    }

    #[gpui::test]
    fn a_card_takes_the_columns_field_and_the_lanes(cx: &mut TestAppContext) {
        let mut t1 = card("t1", "b", "s-todo");
        t1.priority = Some(PriorityLevel::High);
        let (h, board, drops) = mount_board(cx, vec![card("t0", "a", "s-todo"), t1], "b1");
        // Into another column: its status.
        let doing = bounds(cx, h, "col-s-doing");
        drag_between(cx, h, "card-t0", in_row(doing, 60., 3.0));
        let d = drops.borrow().last().cloned().expect("a drop");
        assert_eq!(d.task_id, "t0");
        assert_eq!(d.status_id.as_deref(), Some("s-doing"));

        // Lanes by priority: into another lane, the lane's value.
        board.update(cx, |b, cx| {
            b.set_display(BoardGroupBy::Status, BoardLanes::Priority, cx)
        });
        cx.run_until_parked();
        let unset = bounds(cx, h, "lane-unset-col-s-todo");
        drag_between(cx, h, "card-t1", in_row(unset, 60., 0.9));
        let d = drops.borrow().last().cloned().expect("a lane drop");
        assert_eq!(d.task_id, "t1");
        assert_eq!(d.priority, Some(None));
    }

    #[gpui::test]
    fn an_area_column_takes_nothing(cx: &mut TestAppContext) {
        let mut other = card("t9", "z", "s-todo");
        other.bucket_id = "b2".into();
        let (h, board, drops) = mount_board(cx, vec![card("t0", "a", "s-todo"), other], "all");
        board.update(cx, |b, cx| {
            b.set_display(BoardGroupBy::Area, BoardLanes::None, cx)
        });
        cx.run_until_parked();
        let target = bounds(cx, h, "card-t9");
        drag_between(cx, h, "card-t0", in_row(target, 60., 1.5));
        assert!(drops.borrow().is_empty(), "an area column takes no drops");
    }

    #[gpui::test]
    fn reorder_only_in_manual_order(cx: &mut TestAppContext) {
        let tasks = vec![
            card("t0", "a", "s-todo"),
            card("t1", "b", "s-todo"),
            card("t2", "c", "s-todo"),
        ];
        let (h, board, drops) = mount_board(cx, tasks, "b1");
        let t1 = bounds(cx, h, "card-t1");
        drag_between(cx, h, "card-t0", in_row(t1, 60., 0.8));
        let d = drops
            .borrow()
            .last()
            .cloned()
            .expect("a reorder in manual order");
        let p = d.position.expect("a position");
        assert!(p.as_str() > "b" && p.as_str() < "c", "{p}");

        board.update(cx, |b, cx| {
            b.set_order(moduo_tasks_core::order::TaskOrder::Title, cx)
        });
        cx.run_until_parked();
        let before = drops.borrow().len();
        let t2 = bounds(cx, h, "card-t2");
        drag_between(cx, h, "card-t0", in_row(t2, 60., 0.8));
        assert_eq!(
            drops.borrow().len(),
            before,
            "a sorted board reorders nothing"
        );
    }
}
