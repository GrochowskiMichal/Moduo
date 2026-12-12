//! The app's side of crash and launch health (ND-2, `moduo-health`): started once the logs are
//! up (a release build with a baked PostHog key only), the run marked once this launch owns the
//! app, `native_launch` at the first window, the mark cleared at a normal quit. A second launch
//! and a tooling run never mark or clear anything (`Health` only clears a run it began).

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

use moduo_health::{baked, posthog_sender, unclean, Facts, Health};

static HEALTH: OnceLock<Health> = OnceLock::new();

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Starts PostHog and its panic hook. Nothing without a baked key (every debug build).
pub fn init(data_dir: &Path) {
    let Some(key) = baked::current() else {
        return;
    };
    // Installed before PostHog's, which chains to it: a panic is sent first, then the marker
    // says the run ended in a panic, so the next launch doesn't count it again as a crash.
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(health) = HEALTH.get() {
            health.note_panic();
        }
        previous(info);
    }));
    let facts = Facts::current();
    let install_id = moduo_health::install_id(data_dir);
    let Some(sender) = posthog_sender::start(&key, facts.clone(), install_id.clone(), home())
    else {
        return;
    };
    let mut health = Health::new(data_dir, facts, sender).with_install_id(install_id);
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
}

/// The first window is ready (`App::on_ready`).
pub fn launched() {
    if let Some(health) = HEALTH.get() {
        health.launched();
    }
}

/// The updater threw away `build` (ND-6).
pub fn update_rejected(build: u64, reason: &str) {
    if let Some(health) = HEALTH.get() {
        health.update_rejected(build, reason);
    }
}

/// A normal quit (`App::on_quit`).
pub fn quit() {
    if let Some(health) = HEALTH.get() {
        health.clean_quit();
    }
}
