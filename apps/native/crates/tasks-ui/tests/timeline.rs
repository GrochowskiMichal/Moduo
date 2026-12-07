//! NT-46 contract: the Timeline lists every task as a row and opens with Today in view.
//! React: `task-timeline-view.tsx`, `use-timeline-viewport.ts`. NT-47: editing on the canvas
//! (`use-timeline-canvas.ts`, `timeline-drag-store.ts`, `use-timeline-writes.tsx`,
//! `timeline-deps-layer.tsx`, `use-timeline-drop.tsx`). That only the visible rows are built
//! waits for the drawing.

mod timeline_fixtures;

use moduo_contracts::model::Task;
use moduo_tasks_core::timeline::drag::SpanEdge;
use moduo_tasks_core::timeline::{key_of_day, DaySpan};
use moduo_tasks_ui::intent::{SpanTarget, TimelineIntent};
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::timeline::{TimelineGrab, TimelineItemKind};
use moduo_tasks_ui::TasksUi;
use timeline_fixtures::*;

#[test]
fn two_thousand_rows_are_worked_out_once() {
    let tasks: Vec<Task> = (0..2000)
        .map(|i| {
            let day = format!("2026-{:02}-{:02}", 1 + (i % 12), 1 + (i % 28));
            task(&format!("t{i}"), &format!("a{i:05}"), Some(&day))
        })
        .collect();
    let t = mount(tasks, "p1");
    let rows = t.timeline.rows().len();
    assert!(rows >= 2000, "every task has a row: {rows}");
}

#[test]
fn today_is_in_view_on_open() {
    let tasks = vec![
        task("t0", "a", Some("2025-01-10")),
        task("t1", "b", Some("2027-06-01")),
    ];
    let t = mount(tasks, "p1");
    let x = t.timeline.today_x(&t.ctx);
    let w = t.timeline.track_width();
    assert!(x >= 0.0 && x <= w, "today at {x} in a {w} px track");
    assert!(
        (x - w * 0.25).abs() <= t.timeline.day_width(),
        "a quarter across"
    );
}

// ── NT-47: editing on the canvas ──

fn edit_mount(tasks: Vec<Task>, relations: Vec<(&str, &str)>) -> TasksUi {
    let s = snap(
        tasks,
        vec![section(Some(("2026-10-10", "2026-10-20")))],
        relations,
    );
    mount_snap(s, "p1")
}

fn x_of(t: &TasksUi, key: &str) -> f32 {
    t.timeline.window_x_of_day(day(key)).unwrap()
}

const Y: f32 = 300.0;

/// Press with `grab` at `from`, move in four steps by `dx`, leave the button down.
fn drag_by(t: &mut TasksUi, grab: TimelineGrab, from: f32, dx: f32) -> f32 {
    t.act(|t| t.timeline.press(grab, (from, Y), &t.ctx));
    let mut at = from;
    for i in 1..=4 {
        at = from + dx * i as f32 / 4.0;
        t.timeline.drag_move((at, Y), true);
    }
    at
}

fn up(t: &mut TasksUi, at: f32) {
    t.act(|t| t.timeline.drag_up((at, Y), &mut t.out));
}

fn point(id: &str, key: &str) -> TimelineGrab {
    TimelineGrab::Point {
        task_id: id.into(),
        day: day(key),
    }
}

#[test]
fn drag_moves_an_edge_resizes() {
    let mut t = edit_mount(vec![in_s1("t0", "a", Some("2026-10-12"))], vec![]);
    let dw = t.timeline.day_width() as f32;
    let from = x_of(&t, "2026-10-12");
    let at = drag_by(&mut t, point("t0", "2026-10-12"), from, 3.0 * dw);
    assert_eq!(
        t.timeline.preview_day("t0", day("2026-10-12")),
        day("2026-10-15"),
        "the mark follows"
    );
    up(&mut t, at);
    assert_eq!(
        intents(&mut t),
        vec![TimelineIntent::Move {
            task_id: "t0".into(),
            from: "2026-10-12".into(),
            to: "2026-10-15".into(),
        }]
    );
    assert_eq!(
        t.timeline.preview_day("t0", day("2026-10-12")),
        day("2026-10-12"),
        "the store moves it, not the view"
    );

    let band = t
        .timeline
        .rows()
        .iter()
        .find(|r| r.kind == TimelineItemKind::Section)
        .and_then(|r| r.band.zip(r.target.clone()))
        .expect("the section's band");
    let span = |a: &str, b: &str| DaySpan {
        start: day(a),
        end: day(b),
    };
    assert_eq!(
        band,
        (
            span("2026-10-10", "2026-10-20"),
            SpanTarget::Section("s1".into())
        )
    );
    let grab = |edge| TimelineGrab::Band {
        target: SpanTarget::Section("s1".into()),
        span: band.0,
        edge,
    };
    let x = x_of(&t, "2026-10-20");
    let at = drag_by(&mut t, grab(SpanEdge::End), x, 2.0 * dw);
    up(&mut t, at);
    let x = x_of(&t, "2026-10-10");
    let at = drag_by(&mut t, grab(SpanEdge::Start), x, -dw);
    up(&mut t, at);
    assert_eq!(
        intents(&mut t),
        vec![
            TimelineIntent::Resize {
                target: SpanTarget::Section("s1".into()),
                edge: SpanEdge::End,
                from: span("2026-10-10", "2026-10-20"),
                to: span("2026-10-10", "2026-10-22"),
            },
            TimelineIntent::Resize {
                target: SpanTarget::Section("s1".into()),
                edge: SpanEdge::Start,
                from: span("2026-10-10", "2026-10-20"),
                to: span("2026-10-09", "2026-10-20"),
            },
        ]
    );
}

#[test]
fn a_click_after_a_drag_is_swallowed() {
    let mut t = edit_mount(vec![in_s1("t0", "a", Some("2026-10-12"))], vec![]);
    let dw = t.timeline.day_width() as f32;
    let mark = x_of(&t, "2026-10-12");
    // Nothing selected (the backstop's pick cleared), so an open shows.
    t.select(None);
    let at = drag_by(&mut t, point("t0", "2026-10-12"), mark, 2.0 * dw);
    up(&mut t, at);
    t.act(|t| t.timeline.click_mark("t0", &mut t.out));
    let got = intents(&mut t);
    assert_eq!(got.len(), 1, "one edit: {got:?}");
    assert!(matches!(got[0], TimelineIntent::Move { .. }));
    assert_eq!(
        t.cursor(),
        None,
        "the click that ended the drag opens nothing"
    );
    // Escape mid-drag: nothing.
    let at = drag_by(&mut t, point("t0", "2026-10-12"), mark, 2.0 * dw);
    t.key(TaskKey::TimelineClear);
    up(&mut t, at);
    assert!(
        intents(&mut t).is_empty(),
        "a cancelled drag writes nothing"
    );
    // A plain click still opens.
    t.act(|t| {
        t.timeline
            .press(point("t0", "2026-10-12"), (mark, Y), &t.ctx)
    });
    up(&mut t, mark);
    t.act(|t| t.timeline.click_mark("t0", &mut t.out));
    assert_eq!(t.cursor(), Some("t0"));
}

#[test]
fn a_no_date_task_takes_the_day_under_the_pointer() {
    let tasks = vec![in_s1("t0", "a", Some("2026-10-12")), in_s1("t2", "b", None)];
    let mut t = edit_mount(tasks, vec![]);
    t.timeline.set_no_date_open(true);
    assert_eq!(
        t.timeline.undated(),
        &[("t2".to_string(), "Task t2".to_string())]
    );
    let dw = t.timeline.day_width() as f32;
    let mark = x_of(&t, "2026-10-12");
    let panel = (400.0, 750.0);
    t.act(|t| {
        let grab = TimelineGrab::Undated {
            task_id: "t2".into(),
        };
        t.timeline.press(grab, panel, &t.ctx)
    });
    t.timeline.drag_move((panel.0 + 20.0, panel.1 - 20.0), true);
    t.timeline.drag_move((mark + 5.0 * dw, Y), true);
    // The drop is read where the pointer is let go, not where it last moved.
    up(&mut t, mark + 2.0 * dw);
    assert_eq!(
        intents(&mut t),
        vec![TimelineIntent::DropUndated {
            task_id: "t2".into(),
            day: key_of_day(day("2026-10-14")),
        }]
    );
}

#[test]
fn dependency_lines_follow_their_marks() {
    let tasks = vec![
        in_s1("t0", "a", Some("2026-10-12")),
        in_s1("t1", "b", Some("2026-10-16")),
    ];
    let mut t = edit_mount(tasks, vec![("t0", "t1")]);
    let mark = 12.0;
    let lines = t.timeline.dependency_lines(&t.ctx, mark);
    assert_eq!(lines.len(), 1);
    let l = lines[0].clone();
    assert_eq!((l.blocker.as_str(), l.blocked.as_str()), ("t0", "t1"));
    let x0 = t.timeline.x_on_track(day("2026-10-12"));
    let x1 = t.timeline.x_on_track(day("2026-10-16"));
    assert_eq!(l.from_x, x0 + mark / 2.0);
    assert_eq!(l.to_x, x1 - mark / 2.0);
    assert!(l.to_row > l.from_row);
    let dw = t.timeline.day_width() as f32;
    let x = x_of(&t, "2026-10-16");
    let at = drag_by(&mut t, point("t1", "2026-10-16"), x, 3.0 * dw);
    let moving = t.timeline.dependency_lines(&t.ctx, mark)[0].clone();
    assert_eq!(moving.from_x, l.from_x);
    assert!(
        (moving.to_x - l.to_x - 3.0 * f64::from(dw)).abs() < 1.0,
        "the line follows the dragged mark"
    );
    up(&mut t, at);
    let after = t.timeline.dependency_lines(&t.ctx, mark)[0].clone();
    assert_eq!(after.to_x, l.to_x);
}
