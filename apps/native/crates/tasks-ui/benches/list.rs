//! NT-16 (Gate A): what the Tasks List costs to build per step, over 10,000 synthetic tasks.
//!
//! Run it in release, from `apps/native`:
//!
//! ```sh
//! cargo bench -p moduo-tasks-ui --bench list
//! ```
//!
//! It mounts a `TaskList` in GPUI's test harness (1000×700), then runs two scripts and prints the
//! median and 95th percentile of each step:
//!
//! - **scroll**: wheel steps of one viewport (700 px) from the top until the last task is in view.
//!   A step is the wheel event plus the frames the harness draws around it.
//! - **cursor**: 200 presses of ↓ from the first task, each followed by `render_frame`.
//!
//! The harness's platform draws nothing: these are layout and element-build times on the CPU, not
//! GPU frame times. The real app's frame and key-to-paint numbers are measured by hand (the NT-16
//! PR's "How to measure Gate A").

use std::sync::Arc;
use std::time::{Duration, Instant};

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{CursorNext, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    div, point, prelude::*, px, AnyWindowHandle, Context, Entity, KeyBinding, ScrollDelta,
    TestAppContext, TestDispatcher, Window,
};

const TASKS: usize = 10_000;
const CURSOR_MOVES: usize = 200;

fn bucket() -> Bucket {
    Bucket {
        id: "b1".into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Acme rebrand".into(),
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

struct Host {
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.list.clone())
    }
}

fn stats(name: &str, mut samples: Vec<Duration>) {
    samples.sort();
    let n = samples.len();
    if n == 0 {
        println!("{name}: no samples");
        return;
    }
    let ms = |d: Duration| d.as_secs_f64() * 1000.0;
    let p95 = samples[((n * 95).div_ceil(100)).saturating_sub(1)];
    println!(
        "{name}: {n} steps, median {:.3} ms, p95 {:.3} ms, max {:.3} ms",
        ms(samples[n / 2]),
        ms(p95),
        ms(samples[n - 1]),
    );
}

fn main() {
    let mut cx = TestAppContext::build(TestDispatcher::new(0), Some("list_bench"));
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([KeyBinding::new("down", CursorNext, Some(&p))]);
    });

    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new((0..TASKS).map(task).collect()),
        buckets: Arc::new(vec![bucket()]),
        ..Snapshot::default()
    });
    let clock = Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .expect("a fixed instant"),
        hour12: true,
    };
    let started = Instant::now();
    let window = cx.add_window(move |_, cx| Host {
        list: cx.new(|_| TaskList::new(snap, clock)),
    });
    let host = window.root(&mut cx).expect("the host view");
    let list = host.read_with(&cx, |h, _| h.list.clone());
    // The owner of the cursor is the host here: hand each gesture straight back.
    cx.update(|cx| {
        let l = list.clone();
        list.update(cx, |list, _| {
            list.on_cursor(move |id, _, cx| l.update(cx, |l, cx| l.set_cursor(id, cx)));
        });
    });
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, cx| {
        w.activate_window();
        w.render_frame(cx);
    })
    .expect("the window");
    cx.run_until_parked();
    println!(
        "mount: {TASKS} tasks to the first frame in {:.3} ms",
        started.elapsed().as_secs_f64() * 1000.0
    );

    // Scroll: one viewport per wheel step until the last task is in view.
    let last = format!("task-t{}", TASKS - 1);
    let mut scroll = Vec::new();
    for _ in 0..(TASKS * 2) {
        let (took, done) = cx
            .update_window(h, |_, w, cx| {
                let t = Instant::now();
                w.scroll(
                    "task-list",
                    ScrollDelta::Pixels(point(px(0.), px(-700.))),
                    cx,
                );
                let took = t.elapsed();
                let done = w.try_find(last.clone()).is_some_and(|r| r.visible());
                (took, done)
            })
            .expect("the window");
        cx.run_until_parked();
        scroll.push(took);
        if done {
            break;
        }
    }
    stats("scroll (wheel step, 700 px)", scroll);

    // Cursor: 200 presses of down from the first task, each to its frame.
    cx.update(|cx| list.update(cx, |l, cx| l.set_cursor(Some("t0".into()), cx)));
    cx.update_window(h, |_, w, cx| {
        let focus = list.update(cx, |l, cx| l.focus_handle(cx));
        w.focus(&focus, cx);
        w.render_frame(cx);
    })
    .expect("the window");
    cx.run_until_parked();
    let mut keys = Vec::new();
    for _ in 0..CURSOR_MOVES {
        let took = cx
            .update_window(h, |_, w, cx| {
                let t = Instant::now();
                w.press("down", cx);
                w.render_frame(cx);
                t.elapsed()
            })
            .expect("the window");
        cx.run_until_parked();
        keys.push(took);
    }
    let at = cx.update(|cx| list.read(cx).cursor().map(str::to_string));
    stats("cursor (down + frame)", keys);
    println!("cursor ended on {at:?} (expected t{CURSOR_MOVES})");
}
