//! Gate A timestamps (NT-16): with `MODUO_PERF=1`, the log file gets the process start and the
//! first frame after the Tasks List built rows, as milliseconds since start. Unset, each hook is
//! one load of a cached flag and nothing else.
//!
//! The first-rows line is written at the start of the frame after the one that built the rows (the
//! window's next-frame callback), so it reads up to one frame late.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Instant;

use moduo_tasks_ui::list::TaskList;
use moduo_ui::gpui::{App, Entity, Window};

static START: OnceLock<Option<Instant>> = OnceLock::new();
static WATCHING: AtomicBool = AtomicBool::new(false);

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

/// From the Tasks centre's render: watches frames until the List has built rows, once a run.
pub fn watch_first_rows(list: &Entity<TaskList>, window: &Window) {
    let Some(t) = start() else { return };
    if WATCHING.swap(true, Ordering::Relaxed) {
        return;
    }
    next(list.clone(), t, window);
}

fn next(list: Entity<TaskList>, t: Instant, window: &Window) {
    window.on_next_frame(move |window: &mut Window, cx: &mut App| {
        let rows = list.read(cx).rows_built();
        if rows > 0 {
            let tasks = list.read(cx).len();
            tracing::info!(
                target: "moduo::perf",
                elapsed_ms = ms(t),
                rows,
                tasks,
                "perf: first list frame with rows"
            );
        } else {
            next(list, t, window);
        }
    });
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}
