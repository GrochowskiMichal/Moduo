//! The window's own scenarios: scroll, place switches and arrow keys on the loaded workspace.

use moduo_tasks_ui::list::LIST_KEY;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::TasksHost as _;
use moduo_ui::rune::{Key, KeyEvent, Mods};

use crate::fixture::project_id;
use crate::harness::{first_row, frame, pick, settle, view_runs, Rt, DT};
use crate::stats::{time, Row, Samples};
use crate::Plan;

/// Where the pointer rests when it is "away": the top bar's corner, off the list.
const AWAY: (f32, f32) = (5.0, 5.0);
const SCROLL_FRAMES: usize = 200;
const SCROLL_STEP: f32 = 30.0;
const KEYS: usize = 50;

fn list_centre(rt: &Rt) -> (f32, f32) {
    rt.find("task-list-body").expect("the list body is drawn")
}

/// 1. Scroll All 30 px a frame for 200 frames at 120 Hz, the pointer resting over the list or
///    away from it: each frame's CPU ms, the view runs, the elements drawn.
pub fn scroll(rt: &mut Rt, size: usize, over: bool, plan: &Plan) -> Row {
    let (x, y) = list_centre(rt);
    // Back to the top, the pointer where this run wants it.
    rt.wheel(x, y, 1.0e7);
    let (px, py) = if over { (x, y) } else { AWAY };
    rt.pointer_move(px, py);
    settle(rt, 20);
    for _ in 0..plan.warm_frames {
        rt.wheel(x, y, -SCROLL_STEP);
        rt.frame(DT);
    }
    let runs = view_runs(rt);
    let mut frames = Samples::default();
    for _ in 0..SCROLL_FRAMES {
        let ((), ms) = time(|| {
            rt.wheel(x, y, -SCROLL_STEP);
            rt.frame(DT);
        });
        frames.push(ms);
    }
    let runs = view_runs(rt) - runs;
    let elements = rt.elements().len();
    let nodes = rt.stats.layout_nodes;
    Row::new(size, if over { "scroll.over" } else { "scroll.away" })
        .timing("frame_ms", frames)
        .count("view_runs", runs as f64)
        .count("elements", elements as f64)
        .count("layout_nodes", nodes as f64)
}

/// 4. Place switches: All -> My tasks -> a project -> Upcoming (-> All again for the next run).
///    Each step's pick plus the frame that draws it.
pub fn places(rt: &mut Rt, size: usize, plan: &Plan) -> Row {
    rt.pointer_move(AWAY.0, AWAY.1);
    let project = project_id(0);
    let steps: [(&'static str, &str); 4] = [
        ("to_mine_ms", "mine"),
        ("to_project_ms", project.as_str()),
        ("to_upcoming_ms", "upcoming"),
        ("to_all_ms", "all"),
    ];
    let mut samples: Vec<Samples> = vec![Samples::default(); steps.len()];
    let runs = view_runs(rt);
    let since = std::time::Instant::now();
    let mut run = 0;
    while plan.more(run, since) {
        for (i, (_, place)) in steps.iter().enumerate() {
            let ms = pick(rt, place) + frame(rt);
            if run >= plan.warm {
                samples[i].push(ms);
            }
        }
        settle(rt, 2);
        run += 1;
    }
    let runs = view_runs(rt) - runs;
    let mut row = Row::new(size, "place_switch");
    for (i, s) in samples.into_iter().enumerate() {
        row = row.timing(steps[i].0, s);
    }
    row.count("view_runs", runs as f64)
}

/// 5. ↓ 50 times down All, the List focused with the cursor on its first row: each key's ms
///    (the key, its handler and the frame that draws it).
pub fn arrows(rt: &mut Rt, size: usize, plan: &Plan) -> Row {
    let first = first_row(rt);
    let (x, y) = list_centre(rt);
    rt.wheel(x, y, 1.0e7);
    rt.pointer_move(AWAY.0, AWAY.1);
    rt.update(|s, tx| {
        s.tasks().act(|t| t.select(Some(first.clone())));
        tx.focus(LIST_KEY, false);
    });
    settle(rt, 10);
    let down = KeyEvent {
        key: Key::Down,
        mods: Mods::default(),
    };
    for _ in 0..plan.warm_keys {
        rt.key(down.clone());
        rt.frame(DT);
    }
    let order = rt.state.tasks().list.order();
    let start = rt.state.tasks().cursor().map(str::to_string);
    let at = |c: &Option<String>| order.iter().position(|id| Some(id) == c.as_ref());
    let runs = view_runs(rt);
    let mut keys = Samples::default();
    // MODUO_PERF_RUNS: more keys for a profiler (never for budgets).
    let n = std::env::var("MODUO_PERF_RUNS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(KEYS);
    for _ in 0..n {
        let ((), ms) = time(|| {
            rt.key(down.clone());
            rt.frame(DT);
        });
        keys.push(ms);
    }
    let runs = view_runs(rt) - runs;
    let end = rt.state.tasks().cursor().map(str::to_string);
    let moved = match (at(&start), at(&end)) {
        (Some(a), Some(b)) => b.saturating_sub(a),
        _ => 0,
    };
    assert_eq!(moved, n, "every ↓ moved the cursor one row");
    Row::new(size, "arrow_down")
        .timing("key_ms", keys)
        .count("view_runs", runs as f64)
}

/// 7. The minute turning (the clock's ticker): every date reads again (`set_clock`), then the
///    frame. The harness's clock is frozen otherwise, so this never lands inside another scenario.
pub fn minute(rt: &mut Rt, size: usize, plan: &Plan) -> Row {
    // The window's clock: the frozen instant (`words::clock`, as the ticker reads it).
    let base = moduo_tasks_ui::words::clock();
    let later = Clock {
        now: base
            .now
            .checked_add(jiff::Span::new().minutes(1))
            .expect("a minute later"),
        ..base.clone()
    };
    let mut ticks = Samples::default();
    let since = std::time::Instant::now();
    let mut run = 0;
    while plan.more(run, since) {
        let clock = if run % 2 == 0 { &later } else { &base };
        let mut ui = 0.0;
        rt.update(|s, _| {
            ui = time(|| {
                s.tasks().set_clock(clock.clone());
            })
            .1;
        });
        let ms = ui + frame(rt);
        if run >= plan.warm {
            ticks.push(ms);
        }
        run += 1;
    }
    rt.update(|s, _| {
        s.tasks().set_clock(base.clone());
    });
    rt.frame(DT);
    Row::new(size, "minute_tick").timing("tick_ms", ticks)
}
