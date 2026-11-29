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
