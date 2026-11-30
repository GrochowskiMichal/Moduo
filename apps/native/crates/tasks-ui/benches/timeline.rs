//! NT-51 (Gate B): what the Tasks Timeline costs to build per step, over 2,000 dated tasks.
//!
//! Run it in release, from `apps/native`:
//!
//! ```sh
//! cargo bench -p moduo-tasks-ui --bench timeline
//! ```
//!
//! It mounts a `TimelineView` (one project, 2,000 tasks due across 2026) in GPUI's test harness
//! (1400×800), the list bench's harness, then runs two scripts and prints the median and 95th
//! percentile of each step, with the rows built per frame:
//!
//! - **scroll**: wheel steps of 700 px down the rows until the last row is in view.
//! - **zoom**: 40 zoom changes cycling Week → Month → Quarter → Year, each followed by a frame.
//!
//! As in `list.rs`, these are CPU layout and element-build times, not GPU frame times.

use std::sync::Arc;
use std::time::{Duration, Instant};

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::timeline::TIMELINE_ZOOMS;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_keys::timeline_bindings;
use moduo_tasks_ui::timeline_view::TimelineView;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    div, point, prelude::*, px, AnyWindowHandle, Context, Entity, ScrollDelta, TestAppContext,
    TestDispatcher, Window,
};

const TASKS: usize = 2_000;
const ZOOMS: usize = 40;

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

fn bucket() -> Bucket {
    Bucket {
        id: "p1".into(),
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

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .expect("a fixed instant"),
        hour12: true,
    }
}

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task number {i}"),
        position: format!("a{i:05}"),
        status: TaskStatus::Todo,
        due_on: Some(format!("2026-{:02}-{:02}", 1 + (i % 12), 1 + (i % 28))),
        ..Task::default()
    }
}

struct Host {
    view: Entity<TimelineView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.view.clone())
    }
}

fn median(mut v: Vec<usize>) -> (usize, usize) {
    v.sort_unstable();
    (
        v.get(v.len() / 2).copied().unwrap_or(0),
        v.last().copied().unwrap_or(0),
    )
}

fn main() {
    let mut cx = TestAppContext::build(TestDispatcher::new(0), Some("timeline_bench"));
    cx.update(moduo_ui::init);
    cx.update(|cx| cx.bind_keys(timeline_bindings()));

    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new((0..TASKS).map(task).collect()),
        buckets: Arc::new(vec![bucket()]),
        ..Snapshot::default()
    });
    let started = Instant::now();
    let window = cx.add_window(move |_, cx| Host {
        view: cx.new(|cx| {
            let mut v = TimelineView::new(snap, clock());
            v.set_place("p1", cx);
            v
        }),
    });
    let host = window.root(&mut cx).expect("the host view");
    let view = host.read_with(&cx, |h, _| h.view.clone());
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, cx| {
        w.activate_window();
        w.render_frame(cx);
    })
    .expect("the window");
    cx.run_until_parked();
    let (rows, built, last) = cx.update(|cx| {
        let v = view.read(cx);
        let last = v.rows().last().map(|r| r.key.clone()).unwrap_or_default();
        (v.rows().len(), v.rows_built(), last)
    });
    println!(
        "mount: {TASKS} tasks ({rows} rows) to the first frame in {:.3} ms, {built} rows built",
        started.elapsed().as_secs_f64() * 1000.0
    );

    let last = format!("timeline-row-{last}");
    let mut scroll = Vec::new();
    let mut builds = Vec::new();
    for _ in 0..(TASKS * 2) {
        let (took, done) = cx
            .update_window(h, |_, w, cx| {
                let t = Instant::now();
                w.scroll(
                    "timeline-rows",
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
        builds.push(cx.update(|cx| view.read(cx).rows_built()));
        if done {
            break;
        }
    }
    stats("scroll (wheel step, 700 px)", scroll);
    let (m, x) = median(builds);
    println!("rows built per scroll frame: median {m}, max {x}");

    let mut zooms = Vec::new();
    let mut builds = Vec::new();
    for i in 0..ZOOMS {
        let zoom = TIMELINE_ZOOMS[i % TIMELINE_ZOOMS.len()];
        let took = cx
            .update_window(h, |_, w, cx| {
                let t = Instant::now();
                view.update(cx, |v, cx| v.set_zoom(zoom, cx));
                w.render_frame(cx);
                t.elapsed()
            })
            .expect("the window");
        cx.run_until_parked();
        zooms.push(took);
        builds.push(cx.update(|cx| view.read(cx).rows_built()));
    }
    stats("zoom (set_zoom + frame)", zooms);
    let (m, x) = median(builds);
    println!("rows built per zoom frame: median {m}, max {x}");
}
