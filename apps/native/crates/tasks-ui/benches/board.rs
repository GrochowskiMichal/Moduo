//! NT-51 (Gate B): what the Tasks Board costs to build per step, with 400 cards in each column.
//!
//! Run it in release, from `apps/native`:
//!
//! ```sh
//! cargo bench -p moduo-tasks-ui --bench board
//! ```
//!
//! It mounts a `TaskBoard` (by status: Backlog, To do, Doing, Done; 400 cards each) in GPUI's test
//! harness (1400×800), the list bench's harness, then runs two scripts and prints the median and
//! 95th percentile of each step:
//!
//! - **scroll**: wheel steps of 700 px down the To do column until its last card is in view.
//! - **cursor**: 200 presses of ↓ from the column's first card, each followed by `render_frame`.
//!
//! As in `list.rs`, these are CPU layout and element-build times, not GPU frame times.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::TaskBoard;
use moduo_tasks_ui::keys::{CursorNext, KEY_CONTEXT};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    div, point, prelude::*, px, AnyWindowHandle, Context, Entity, KeyBinding, ScrollDelta,
    TestAppContext, TestDispatcher, Window,
};

const PER_COLUMN: usize = 400;
const CURSOR_MOVES: usize = 200;
const COLUMNS: [(&str, TaskStatusCategory, TaskStatus, &str); 4] = [
    (
        "s-backlog",
        TaskStatusCategory::Backlog,
        TaskStatus::Todo,
        "Backlog",
    ),
    (
        "s-todo",
        TaskStatusCategory::Todo,
        TaskStatus::Todo,
        "To do",
    ),
    (
        "s-doing",
        TaskStatusCategory::InProgress,
        TaskStatus::InProgress,
        "Doing",
    ),
    ("s-done", TaskStatusCategory::Done, TaskStatus::Done, "Done"),
];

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

fn statuses() -> Vec<ProjectStatus> {
    COLUMNS
        .iter()
        .enumerate()
        .map(|(i, (id, category, _, name))| ProjectStatus {
            id: (*id).into(),
            workspace_id: "w".into(),
            project_id: Some("p1".into()),
            category: *category,
            name: (*name).into(),
            position: i as f64,
            hidden: false,
            created_at: String::new(),
            updated_at: String::new(),
        })
        .collect()
}

fn tasks() -> Vec<Task> {
    let mut out = Vec::new();
    for (c, (status_id, category, status, _)) in COLUMNS.iter().enumerate() {
        for i in 0..PER_COLUMN {
            out.push(Task {
                id: format!("c{c}t{i}"),
                workspace_id: "w".into(),
                bucket_id: "p1".into(),
                title: format!("Card number {i}"),
                position: format!("{i:06}"),
                status: *status,
                status_id: Some((*status_id).into()),
                status_category: Some(*category),
                ..Task::default()
            });
        }
    }
    out
}

struct Host {
    board: Entity<TaskBoard>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.board.clone())
    }
}

fn main() {
    let mut cx = TestAppContext::build(TestDispatcher::new(0), Some("board_bench"));
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([KeyBinding::new("down", CursorNext, Some(&p))]);
    });

    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks()),
        buckets: Arc::new(vec![bucket()]),
        statuses: Arc::new(statuses()),
        ..Snapshot::default()
    });
    let started = Instant::now();
    let window = cx.add_window(move |_, cx| Host {
        board: cx.new(|cx| {
            let mut b = TaskBoard::new(snap, clock());
            b.set_place("p1", cx);
            b
        }),
    });
    let host = window.root(&mut cx).expect("the host view");
    let board = host.read_with(&cx, |h, _| h.board.clone());
    let seen: Rc<RefCell<Option<String>>> = Rc::default();
    cx.update(|cx| {
        let (b, s) = (board.clone(), seen.clone());
        board.update(cx, |board, _| {
            board.on_cursor(move |id, _, cx| {
                s.borrow_mut().clone_from(&id);
                b.update(cx, |b, cx| b.set_cursor(id, cx));
            });
        });
    });
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, cx| {
        w.activate_window();
        w.render_frame(cx);
    })
    .expect("the window");
    cx.run_until_parked();
    let (cols, built) = cx.update(|cx| {
        let b = board.read(cx);
        let cols: Vec<(String, usize)> = b
            .columns()
            .iter()
            .map(|c| (c.key.clone(), c.tasks.len()))
            .collect();
        (cols, b.cards_built())
    });
    println!(
        "mount: {} cards in {cols:?} to the first frame in {:.3} ms, {built} cards built",
        PER_COLUMN * COLUMNS.len(),
        started.elapsed().as_secs_f64() * 1000.0
    );

    // The To do column: its key is the one holding c1t0.
    let key = cx.update(|cx| {
        board
            .read(cx)
            .columns()
            .iter()
            .find(|c| c.tasks.iter().any(|t| t.id == "c1t0"))
            .map(|c| c.key.clone())
            .expect("the To do column")
    });
    let stack = format!("colcell-{key}-stack");
    let last = format!("card-c1t{}", PER_COLUMN - 1);
    let mut scroll = Vec::new();
    let mut builds = Vec::new();
    for _ in 0..(PER_COLUMN * 2) {
        let (took, done) = cx
            .update_window(h, |_, w, cx| {
                let t = Instant::now();
                w.scroll(
                    stack.clone(),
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
        builds.push(cx.update(|cx| board.read(cx).cards_built()));
        if done {
            break;
        }
    }
    stats("scroll (wheel step, 700 px, one column)", scroll);
    builds.sort_unstable();
    println!(
        "cards built per scroll frame: median {}, max {}",
        builds.get(builds.len() / 2).copied().unwrap_or(0),
        builds.last().copied().unwrap_or(0)
    );

    // Cursor: 200 presses of down from the column's first card, each to its frame.
    // A click on the first card puts the cursor there and gives the Board the keys.
    cx.update_window(h, |_, w, cx| {
        w.scroll(
            stack.clone(),
            ScrollDelta::Pixels(point(px(0.), px(1_000_000.))),
            cx,
        );
        w.render_frame(cx);
        w.click("card-c1t0", cx);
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
    stats("cursor (down + frame)", keys);
    println!(
        "cursor ended on {:?} (expected c1t{CURSOR_MOVES})",
        seen.borrow()
    );
}
