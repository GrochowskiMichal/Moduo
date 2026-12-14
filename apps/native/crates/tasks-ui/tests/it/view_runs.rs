//! What a frame costs the views: a pointer resting on the List while it scrolls writes no state
//! and runs no view (hover is paint only), and a cursor move leaves what the rail reads alone, so
//! its region is reused.

use crate::list_support;

use std::cell::Cell;
use std::sync::Arc;

use list_support::{clock, snapshot, task};
use moduo_tasks_ui::root::tasks_view;
use moduo_tasks_ui::{TasksHost, TasksIntent, TasksUi};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime, Tracked};

thread_local! {
    static VIEWS: Cell<u32> = const { Cell::new(0) };
}

struct Host {
    t: TasksUi,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }
    fn run(&mut self, _: Vec<TasksIntent>) {}
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    VIEWS.with(|v| v.set(v.get() + 1));
    let mut ov = Overlays::new(cx);
    let body = tasks_view::<Host>(&s.t, &mut ov);
    root(body, ov)
}

fn views() -> u32 {
    VIEWS.with(Cell::get)
}

fn mounted(n: usize) -> Runtime<Host> {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(snapshot((0..n).map(task).collect())));
    t.pick("all");
    t.flush();
    t.take_intents();
    let mut rt = Runtime::new(Host { t }, view, (1440.0, 900.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

fn rect(rt: &Runtime<Host>, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .unwrap_or_else(|| panic!("no {key}"))
        .rect
}

/// View runs while the List scrolls 60 steps down and back, the pointer resting at `at`.
fn runs_while_scrolling(rt: &mut Runtime<Host>, at: (f32, f32), over: (f32, f32)) -> u32 {
    rt.pointer_move(at.0, at.1);
    settle(rt);
    let before = views();
    for i in 0..120 {
        rt.wheel(over.0, over.1, if i < 60 { -24.0 } else { 24.0 });
        rt.pointer_move(at.0, at.1);
        rt.frame(1.0 / 60.0);
    }
    views() - before
}

#[test]
fn rows_passing_under_a_resting_pointer_write_nothing() {
    let mut rt = mounted(400);
    let r = rect(&rt, "task-list");
    let list = (r[0] + r[2] / 2.0, r[1] + r[3] / 2.0);
    let away = runs_while_scrolling(&mut rt, (1.0, 1.0), list);
    let over = runs_while_scrolling(&mut rt, list, list);
    // Hover is paint only (the Row's hover group shows the Focus mark): rows entering and
    // leaving the pointer run no view, so a pointer on the list costs what one off it does (a
    // window move may run one either way; a hover in state ran one per row crossed, 60 here).
    assert!(
        over <= away + 2,
        "pointer over: {over} view runs, away: {away}"
    );
    assert!(over <= 6, "{over} view runs in 120 scroll frames");
}

#[test]
fn a_cursor_move_leaves_the_rail_alone() {
    let mut rt = mounted(40);
    let first = rect(&rt, "task-t0");
    rt.pointer_down(first[0] + 40.0, first[1] + first[3] / 2.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(first[0] + 40.0, first[1] + first[3] / 2.0);
    settle(&mut rt);
    assert_eq!(rt.state.t.cursor(), Some("t0"));
    // What the rail reads (its own state, the views, the facts it names, the List's filters and
    // drag through their own cells): a cursor move writes none of it.
    let read = |t: &TasksUi| {
        [
            Tracked::version(&t.rail),
            Tracked::version(&t.views),
            Tracked::version(&t.ctx.snapshot),
            Tracked::version(&t.ctx.data),
            Tracked::version(&t.ctx.selection),
            Tracked::version(&t.ctx.place),
            Tracked::version(&t.ctx.can_edit),
            Tracked::version(&t.ctx.people),
        ]
    };
    let before = read(&rt.state.t);
    let cursor = Tracked::version(&rt.state.t.ctx.cursor);
    for _ in 0..3 {
        rt.key(KeyEvent {
            key: Key::Down,
            mods: Mods::default(),
        });
        settle(&mut rt);
    }
    assert_eq!(rt.state.t.cursor(), Some("t3"));
    assert_ne!(Tracked::version(&rt.state.t.ctx.cursor), cursor);
    assert_eq!(read(&rt.state.t), before, "the rail's reads are untouched");
}
