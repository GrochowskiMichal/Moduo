//! Gate A timestamps (NT-16): with `MODUO_PERF=1`, the log file gets the process start, the first
//! frame, and (once Tasks is mounted) the first frame after the Tasks List built rows, as
//! milliseconds since start. Unset, each hook is one load of a cached flag and nothing else.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Instant;

static START: OnceLock<Option<Instant>> = OnceLock::new();
static FIRST_FRAME: AtomicBool = AtomicBool::new(false);
static FIRST_ROWS: AtomicBool = AtomicBool::new(false);

/// The start instant, when `MODUO_PERF` is set; call first thing in the process.
pub fn mark_start() {
    START.get_or_init(|| {
        std::env::var_os("MODUO_PERF")
            .filter(|v| !v.is_empty() && v != "0")
            .map(|_| Instant::now())
    });
}

fn start() -> Option<Instant> {
    START.get().copied().flatten()
}

/// Logs the start line (call once logging is up).
pub fn log_start() {
    if let Some(t) = start() {
        tracing::info!(target: "moduo::perf", elapsed_ms = ms(t), "perf: process start");
    }
}

/// From the window's first `poll`: the first frame is being built.
pub fn first_frame() {
    let Some(t) = start() else { return };
    if !FIRST_FRAME.swap(true, Ordering::Relaxed) {
        tracing::info!(target: "moduo::perf", elapsed_ms = ms(t), "perf: first frame");
    }
}

/// From the Tasks host once its List has built rows, once a run.
// TODO(rune-port): call from the Tasks host's poll when `moduo-tasks-ui` is mounted (the GPUI app
// watched `TaskList::rows_built` from the centre's render, `perf.rs` `watch_first_rows`).
pub fn first_rows(rows: usize, tasks: usize) {
    let Some(t) = start() else { return };
    if rows > 0 && !FIRST_ROWS.swap(true, Ordering::Relaxed) {
        tracing::info!(
            target: "moduo::perf",
            elapsed_ms = ms(t),
            rows,
            tasks,
            "perf: first list frame with rows"
        );
    }
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}
