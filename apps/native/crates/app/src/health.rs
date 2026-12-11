//! The app's side of crash and launch health (ND-2, `moduo-health`): started once the logs are
//! up (a release build with a baked PostHog key only), the run marked once this launch owns the
//! app, `native_launch` at the first window, the mark cleared at a normal quit. A second launch
//! and a tooling run never mark or clear anything.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::SystemTime;

use moduo_health::{baked, posthog_sender, unclean, Facts, Health};

static HEALTH: OnceLock<Health> = OnceLock::new();
/// This process marked the run, so it may clear it.
static BEGAN: AtomicBool = AtomicBool::new(false);

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Starts PostHog and its panic hook. Nothing without a baked key (every debug build).
pub fn init(data_dir: &Path) {
    let Some(key) = baked::current() else {
        return;
    };
    let facts = Facts::current();
    let Some(sender) =
        posthog_sender::start(&key, facts.clone(), moduo_health::install_id(data_dir))
    else {
        return;
    };
    let mut health = Health::new(data_dir, facts, sender);
    if let Some(home) = home() {
        health = health.with_home(&home);
    }
    let _ = HEALTH.set(health);
}

/// This launch owns the app: report a crashed last run, mark this one.
pub fn begin_run() {
    let (Some(health), Some(home)) = (HEALTH.get(), home()) else {
        return;
    };
    health.begin_run(&unclean::reports_dir(&home), SystemTime::now());
    BEGAN.store(true, Ordering::SeqCst);
}

/// The first window is ready (`App::on_ready`).
pub fn launched() {
    if let Some(health) = HEALTH.get() {
        health.launched();
    }
}

/// A normal quit (`App::on_quit`).
pub fn quit() {
    if let Some(health) = HEALTH.get() {
        if BEGAN.swap(false, Ordering::SeqCst) {
            health.clean_quit();
        }
    }
}
