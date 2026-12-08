//! The native Tasks performance harness (step 0 of the perf plan). Dev-only; never shipped.
//!
//! Run it from the repo root: `bun run native:perf` (all sizes, a table, `.perf/last.json`) or
//! `bun run native:perf --check` (fails when a scenario is over `apps/native/perf-budgets.json`).
//! Directly: `cd apps/native && cargo run --release -p moduo-perf -- [--sizes 2000,10000]
//! [--only scroll,edit] [--json out.json]`. Always a release build: debug timings mean nothing.
//!
//! Each size builds a deterministic workspace (`fixture`), loads it through the real store from an
//! in-memory server, mounts the real window headless (1440x900, scale 2, signed in, Tasks on All)
//! and runs the scenarios. Nothing reaches the network or the local Supabase stack.

mod fixture;
mod harness;
mod server;
mod stats;
mod store_scenarios;
mod ui_scenarios;

use std::time::Instant;

use serde_json::json;

use crate::harness::{loaded, mount_on, Exec};
use crate::stats::{header, Row};

/// How many runs a scenario makes at a size (more where a run is cheap). A scenario stops early
/// once it has one measured run and has spent `cap_ms`: today's slow paths at 50k take seconds a
/// run, and as the perf steps land the same plan takes more samples on its own.
pub struct Plan {
    pub warm: usize,
    pub runs: usize,
    pub cap_ms: f64,
    pub warm_frames: usize,
    pub warm_keys: usize,
}

impl Plan {
    /// Whether run `run` (0-based, warm-ups first) should happen, the scenario started at `since`.
    pub fn more(&self, run: usize, since: Instant) -> bool {
        run < self.warm + self.runs && (run <= self.warm || stats::ms(since) < self.cap_ms)
    }
}

fn plan(size: usize) -> Plan {
    let (warm, runs, cap_ms) = match size {
        0..=4_999 => (1, 5, f64::INFINITY),
        5_000..=19_999 => (1, 3, 10_000.0),
        _ => (0, 3, 5_000.0),
    };
    // MODUO_PERF_RUNS: many more runs, uncapped, for a profiler to sample (never for budgets).
    let (runs, cap_ms) = match std::env::var("MODUO_PERF_RUNS")
        .ok()
        .and_then(|v| v.parse().ok())
    {
        Some(n) => (n, f64::INFINITY),
        None => (runs, cap_ms),
    };
    Plan {
        warm,
        runs,
        cap_ms,
        warm_frames: 20,
        warm_keys: 5,
    }
}

struct Args {
    sizes: Vec<usize>,
    only: Option<Vec<String>>,
    json: Option<String>,
}

fn args() -> Args {
    let mut a = Args {
        sizes: vec![2_000, 10_000, 50_000],
        only: None,
        json: None,
    };
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--sizes" => {
                a.sizes = it
                    .next()
                    .unwrap_or_default()
                    .split(',')
                    .filter_map(|s| s.trim().parse().ok())
                    .collect();
            }
            "--only" => {
                a.only = it
                    .next()
                    .map(|s| s.split(',').map(|x| x.trim().to_string()).collect());
            }
            "--json" => a.json = it.next(),
            other => {
                eprintln!("moduo-perf: unknown argument {other}");
                std::process::exit(2);
            }
        }
    }
    a
}

fn main() {
    if cfg!(debug_assertions) {
        eprintln!("moduo-perf: a debug build; run with --release (bun run native:perf does)");
    }
    let args = args();
    let wants = |name: &str| {
        args.only
            .as_ref()
            .is_none_or(|o| o.iter().any(|x| x == name))
    };
    // A frozen clock: a minute turning mid-run re-reads every date (`set_clock`), which at 50k
    // tasks costs seconds and would land on a random frame. `minute_tick` measures it instead.
    moduo_ui::clock::freeze(jiff::ZonedDateTime::now());
    let today = moduo_ui::clock::now().date();
    let started = Instant::now();
    let mut rows: Vec<Row> = Vec::new();
    header();
    for &size in &args.sizes {
        let plan = plan(size);
        let fixture = fixture::build(size, today);
        let exec = Exec::new();
        let l = loaded(&exec, &fixture, None);
        let mut rt = mount_on(l.store.snapshot());
        let mut add = |row: Row| {
            row.print();
            rows.push(row);
        };
        if wants("scroll") {
            add(ui_scenarios::scroll(&mut rt, size, false, &plan));
            add(ui_scenarios::scroll(&mut rt, size, true, &plan));
        }
        if wants("arrow") {
            add(ui_scenarios::arrows(&mut rt, size, &plan));
        }
        if wants("place") {
            add(ui_scenarios::places(&mut rt, size, &plan));
            harness::pick(&mut rt, "all");
            harness::settle(&mut rt, 5);
        }
        if wants("minute") {
            add(ui_scenarios::minute(&mut rt, size, &plan));
        }
        if wants("edit") {
            add(store_scenarios::edit(&exec, &l, &mut rt, size, &plan));
        }
        if wants("burst") {
            add(store_scenarios::burst(&l, &mut rt, size, &fixture, &plan));
        }
        drop(rt);
        drop(l);
        if wants("cold") {
            let copy = store_scenarios::device_copy(&exec, &fixture);
            add(store_scenarios::cold(&exec, &copy, &fixture, size, &plan));
        }
    }
    let secs = started.elapsed().as_secs_f64();
    eprintln!("moduo-perf: {} rows in {secs:.1} s", rows.len());
    if let Some(path) = args.json {
        let out = json!({
            "version": 1,
            "build": if cfg!(debug_assertions) { "debug" } else { "release" },
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "seconds": (secs * 10.0).round() / 10.0,
            "results": rows.iter().map(Row::to_json).collect::<Vec<_>>(),
        });
        let text = serde_json::to_string_pretty(&out).expect("json");
        if let Err(e) = std::fs::write(&path, text) {
            eprintln!("moduo-perf: couldn't write {path}: {e}");
            std::process::exit(1);
        }
    }
}
