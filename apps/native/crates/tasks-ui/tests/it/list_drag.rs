//! NT-32/NT-33 contract (AC13 its part): a List row drags as pure data. The drawing records each
//! row's box (`record_rect`), the pointer's moves resolve the hover from the boxes measured now,
//! and the drop goes out as one write (`Drop`), one change for a whole selection (`DropMany`) or a
//! rail drop (`RailDrop`). React: `dnd/task-dnd.tsx`, `dnd/rail-drop.ts`, `dnd/multi-drop.ts`,
//! `row-keys.ts` `stepPosition`. The Board's drag is the Board's (`board.rs`).
//!
//! Waiting for the drawing: the drawn insertion line, nest preview and sorted note (here read as
//! `drag_mark`), and the rail's own hit test (here the rail row under the pointer is passed in).
//!
//! The traps: the hover is resolved from the raw pointer every move (never from deltas); a sorted
//! list refuses a reorder; the Inbox row swallows a drop.

use crate::list_support;

use list_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::display::{tasks_display_base, TasksDisplay};
use moduo_tasks_core::drops::{RailDropAction, RailDropTarget, Rect};
use moduo_tasks_core::order::TaskOrder;
use moduo_tasks_core::selection::{SelectMods, PLAIN_SELECT};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_core::GroupBy;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::layout::Item;
use moduo_tasks_ui::list::{DragMark, LIST_KEY};
use moduo_tasks_ui::{Reply, TasksIntent, TasksUi};

const ROW_H: f32 = 32.;
const WIDTH: f32 = 900.;

/// What the drawing does while laying out: one box per row and header, and the list's own.
fn lay_out(t: &mut TasksUi, list_h: f32) {
    let items: Vec<(String, f32)> = t
        .list
        .items()
        .iter()
        .enumerate()
        .filter_map(|(i, item)| {
            let key = match item {
                Item::Task { facts, .. } => facts.id.clone(),
                Item::Header { key, .. } => format!("h:{key}"),
                _ => return None,
            };
            Some((key, i as f32 * ROW_H))
        })
        .collect();
    for (key, top) in items {
        t.list.record_rect(
            &key,
            Rect {
                left: 0.,
                top,
                width: WIDTH,
                height: ROW_H,
            },
        );
    }
    t.list.record_rect(
        LIST_KEY,
        Rect {
            left: 0.,
            top: 0.,
            width: WIDTH,
            height: list_h,
        },
    );
}

/// A point in a row: `dx` from its left edge, `fy` of its height down.
fn in_row(t: &TasksUi, id: &str, dx: f32, fy: f32) -> (f32, f32) {
    let r = t.list.rect(id).expect("the row has a box");
    (r.left + dx, r.top + r.height * fy)
}

/// Press on `from` and move in steps to `to`, the button held, over `rail` at the end.
fn drag(t: &mut TasksUi, id: &str, from: (f32, f32), to: (f32, f32), rail: Option<RailDropTarget>) {
    let id = id.to_string();
    list(t, |l, ctx, out| l.press_row(&id, from.0, from.1, ctx, out));
    for step in 1..=6 {
        let f = step as f32 / 6.;
        let (x, y) = (from.0 + (to.0 - from.0) * f, from.1 + (to.1 - from.1) * f);
        let over = rail.clone().filter(|_| step == 6);
        t.act(|t| {
            t.list.drag_move(x, y, true, over, &t.ctx);
        });
    }
}

fn up(t: &mut TasksUi, at: (f32, f32), rail: Option<RailDropTarget>) {
    list(t, |l, ctx, out| l.drag_up(at.0, at.1, rail, ctx, out));
}

fn drops(t: &mut TasksUi) -> Vec<BulkWrite> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Drop(w) => Some(w),
            _ => None,
        })
        .collect()
}

fn mount(tasks: Vec<Task>) -> TasksUi {
    let mut t = ui(tasks, "b1");
    lay_out(&mut t, 600.);
    t
}

fn display(t: &mut TasksUi, d: TasksDisplay) {
    t.reply(Reply::Display {
        place: "b1".into(),
        display: Some(d),
    });
    lay_out(t, 600.);
}

#[test]
fn a_drag_left_of_the_indent_reorders_right_of_it_nests() {
    let mut t = mount((0..6).map(task).collect());
    // Left of the indent, the lower half of t2: after t2, before t3.
    let to = in_row(&t, "t2", 10., 0.75);
    let from = in_row(&t, "t0", 200., 0.5);
    drag(&mut t, "t0", from, to, None);
    assert!(
        matches!(t.list.drag_mark(), Some((_, DragMark::Line { .. }))),
        "the insertion line shows while dragging: {:?}",
        t.list.drag_mark()
    );
    assert_eq!(t.list.drag_title().as_deref(), Some("Task number 0"));
    up(&mut t, to, None);
    let got = drops(&mut t);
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
    assert!(t.list.dragging().is_none());

    // Right of the indent on t1: t4 becomes its subtask.
    let to = in_row(&t, "t1", 120., 0.5);
    let from = in_row(&t, "t4", 200., 0.5);
    drag(&mut t, "t4", from, to, None);
    assert!(
        matches!(t.list.drag_mark(), Some((ref id, DragMark::Nest { .. })) if id == "t1"),
        "the nest preview shows: {:?}",
        t.list.drag_mark()
    );
    up(&mut t, to, None);
    let got = drops(&mut t);
    assert_eq!(got.len(), 1);
    assert_eq!(got[0].task_id, "t4");
    assert_eq!(got[0].parent_id, Some(Some("t1".to_string())));
}

#[test]
fn a_press_short_of_the_threshold_is_no_drag() {
    let mut t = mount((0..3).map(task).collect());
    let from = in_row(&t, "t0", 200., 0.5);
    list(&mut t, |l, ctx, out| {
        l.press_row("t0", from.0, from.1, ctx, out)
    });
    t.act(|t| {
        t.list
            .drag_move(from.0 + 2., from.1 + 1., true, None, &t.ctx);
    });
    assert!(
        t.list.dragging().is_none(),
        "under 4 px it is still a press"
    );
    up(&mut t, from, None);
    assert!(drops(&mut t).is_empty());
}

#[test]
fn esc_cancels_and_nothing_moves() {
    let mut t = mount((0..6).map(task).collect());
    let to = in_row(&t, "t3", 10., 0.75);
    let from = in_row(&t, "t0", 200., 0.5);
    drag(&mut t, "t0", from, to, None);
    assert!(t.list.drag_mark().is_some());
    assert!(t.key(TaskKey::ClearCursor), "Esc is the drag's");
    assert!(t.list.drag_mark().is_none(), "Esc takes the line away");
    up(&mut t, to, None);
    assert!(drops(&mut t).is_empty(), "nothing moved");
}

#[test]
fn the_list_scrolls_near_its_edges() {
    let mut t = ui((0..200).map(task).collect(), "b1");
    lay_out(&mut t, 600.);
    let from = in_row(&t, "t0", 200., 0.5);
    let edge = (10., 600. - 2.);
    drag(&mut t, "t0", from, edge, None);
    let first = t.list.dragging().unwrap().scroll;
    assert!(first.0 > 0., "a step down at the bottom edge: {first:?}");
    for _ in 0..5 {
        assert!(t.list.drag_tick(&t.ctx), "it keeps ticking at the edge");
    }
    assert!(
        t.list.dragging().unwrap().scroll.1 > first.1,
        "one step per tick"
    );
    assert_eq!(t.list.drag_pinned(), Some(0), "the dragged row stays built");
    // Away from the edges the ticker stops.
    t.act(|t| {
        t.list.drag_move(10., 300., true, None, &t.ctx);
    });
    assert!(!t.list.drag_tick(&t.ctx));
    up(&mut t, (10., 300.), None);
}

#[test]
fn a_sorted_list_shows_the_note_and_refuses() {
    let mut t = mount((0..6).map(task).collect());
    display(
        &mut t,
        TasksDisplay {
            order: TaskOrder::Title,
            ..tasks_display_base()
        },
    );
    let to = in_row(&t, "t3", 10., 0.25);
    let from = in_row(&t, "t0", 200., 0.5);
    drag(&mut t, "t0", from, to, None);
    assert!(
        matches!(t.list.drag_mark(), Some((_, DragMark::Sorted { .. }))),
        "the sorted note takes the line's place: {:?}",
        t.list.drag_mark()
    );
    up(&mut t, to, None);
    assert!(
        drops(&mut t).is_empty(),
        "a sorted list refuses the reorder"
    );
}

#[test]
fn cross_group_rail_multi() {
    let mut tasks: Vec<Task> = (0..6).map(task).collect();
    for (i, x) in tasks.iter_mut().enumerate() {
        x.priority = Some(if i < 3 {
            PriorityLevel::High
        } else {
            PriorityLevel::Low
        });
    }
    let mut t = mount(tasks);

    // A rail project row: the task moves there; the row under the pointer takes nothing.
    let from = in_row(&t, "t1", 200., 0.5);
    let b2 = Some(RailDropTarget::Bucket("b2".into()));
    drag(&mut t, "t1", from, (20., 10.), b2.clone());
    up(&mut t, (20., 10.), b2);
    let said = t.take_intents();
    assert_eq!(
        said,
        vec![TasksIntent::RailDrop(RailDropAction::Move {
            task_id: "t1".into(),
            bucket_id: "b2".into()
        })],
        "the rail took it, not the row under it"
    );

    // A whole selection drags as one change: t0 the cursor, t2 joined by ⌘-click.
    list(&mut t, |l, ctx, out| l.click("t0", PLAIN_SELECT, ctx, out));
    let toggle = SelectMods {
        range: false,
        toggle: true,
    };
    list(&mut t, |l, ctx, out| l.click("t2", toggle, ctx, out));
    t.take_intents();
    let to = in_row(&t, "t5", 10., 0.75);
    let from = in_row(&t, "t0", 200., 0.5);
    drag(&mut t, "t0", from, to, None);
    up(&mut t, to, None);
    let many: Vec<Vec<String>> = t
        .take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::DropMany { writes, .. } => {
                Some(writes.into_iter().map(|w| w.task_id).collect())
            }
            _ => None,
        })
        .collect();
    assert_eq!(
        many,
        vec![vec!["t0".to_string(), "t2".to_string()]],
        "one change"
    );

    // Grouped by priority: a row dropped into the Low group takes Low.
    t.key(TaskKey::ClearCursor);
    display(
        &mut t,
        TasksDisplay {
            group: GroupBy::Priority,
            ..tasks_display_base()
        },
    );
    t.take_intents();
    let to = in_row(&t, "t4", 10., 0.75);
    let from = in_row(&t, "t0", 200., 0.5);
    drag(&mut t, "t0", from, to, None);
    up(&mut t, to, None);
    let last = drops(&mut t).pop().expect("a drop");
    assert_eq!(last.task_id, "t0");
    assert_eq!(last.priority, Some(Some(PriorityLevel::Low)));
}

#[test]
fn alt_shift_arrows_step_the_position() {
    let mut t = mount((0..6).map(task).collect());
    cursor(&mut t, "t2");
    t.key(TaskKey::MoveDown);
    let d = drops(&mut t).pop().expect("a move");
    let pos = d.position.unwrap();
    assert_eq!(d.task_id, "t2");
    assert!(
        pos.as_str() > "0000000003" && pos.as_str() < "0000000004",
        "{pos}"
    );
    t.key(TaskKey::MoveUp);
    let u = drops(&mut t).pop().unwrap();
    let pos = u.position.unwrap();
    assert!(
        pos.as_str() > "0000000000" && pos.as_str() < "0000000001",
        "{pos}"
    );
}

#[test]
fn a_drop_on_inbox_does_nothing_and_is_swallowed() {
    let mut t = mount((0..6).map(task).collect());
    let from = in_row(&t, "t1", 200., 0.5);
    let inbox = Some(RailDropTarget::Bucket("inbox-b".into()));
    drag(&mut t, "t1", from, (20., 10.), inbox.clone());
    assert_eq!(
        t.list.dragging().and_then(|d| d.rail.clone()),
        Some(None),
        "over the Inbox row: swallowed"
    );
    up(&mut t, (20., 10.), inbox);
    assert!(t.take_intents().is_empty());
}
