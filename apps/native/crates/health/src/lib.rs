//! Crash and launch health (ND-2, specs/native-distribution.md): a release build reports panics
//! to PostHog Error Tracking, one `native_launch` per launch that reaches its window, and a hard
//! crash on the next launch as `native_unclean_exit`; an update the updater threw away is one
//! `native_update_rejected` (ND-6). Every event is personless: its distinct id
//! is a random install id kept in the data folder, never the person or the workspace.
//!
//! Sending sits behind [`Sender`]: PostHog ([`posthog_sender`]) in a release build with a baked
//! key ([`baked`]), a [`Recorder`] in tests. No key, no sender: nothing is sent.

pub mod baked;
pub mod posthog_sender;
pub mod report;
pub mod unclean;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use serde_json::{Map, Value};

use crate::unclean::LeftBehind;

/// The install id's file in the data folder.
pub const INSTALL_ID: &str = "install-id";

/// What a health event says about the build and the machine. Nothing here is the person's.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Facts {
    pub version: String,
    pub build: u64,
    pub git_sha: String,
    pub channel: String,
    pub arch: String,
    pub os_version: String,
}

impl Facts {
    /// This binary and this Mac.
    pub fn current() -> Facts {
        let info = moduo_config::build_info::current();
        Facts {
            version: info.version.to_string(),
            build: info.build,
            git_sha: info.git_sha.to_string(),
            channel: info.channel.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            os_version: os_version().unwrap_or_default(),
        }
    }
}

/// macOS's version (`ProductVersion` in SystemVersion.plist), read without starting a process.
fn os_version() -> Option<String> {
    let plist = std::fs::read_to_string("/System/Library/CoreServices/SystemVersion.plist").ok()?;
    let after = plist.split("<key>ProductVersion</key>").nth(1)?;
    let value = after.split("<string>").nth(1)?.split("</string>").next()?;
    Some(value.trim().to_string())
}

/// One event on its way out.
#[derive(Clone, Debug, PartialEq)]
pub struct HealthEvent {
    pub name: String,
    pub distinct_id: String,
    pub properties: Map<String, Value>,
}

/// Where events go: PostHog in a release build, a [`Recorder`] in tests.
pub trait Sender: Send + Sync {
    fn send(&self, event: HealthEvent);
    /// Waits a bounded time for queued events to go out (at quit).
    fn flush(&self) {}
}

/// A sender that keeps what it is given, for tests.
#[derive(Default)]
pub struct Recorder(Mutex<Vec<HealthEvent>>);

impl Recorder {
    pub fn sent(&self) -> Vec<HealthEvent> {
        self.0.lock().map(|s| s.clone()).unwrap_or_default()
    }
}

impl Sender for Recorder {
    fn send(&self, event: HealthEvent) {
        if let Ok(mut sent) = self.0.lock() {
            sent.push(event);
        }
    }
}

/// This install's health reporting.
pub struct Health {
    data_dir: PathBuf,
    home: Option<PathBuf>,
    facts: Facts,
    install_id: String,
    sender: Arc<dyn Sender>,
    launched: AtomicBool,
    /// This process marked the run (it owns the app), so it may rewrite or clear the marker.
    began: AtomicBool,
}

impl Health {
    pub fn new(data_dir: &Path, facts: Facts, sender: Arc<dyn Sender>) -> Health {
        Health {
            data_dir: data_dir.to_path_buf(),
            home: None,
            facts,
            install_id: install_id(data_dir),
            sender,
            launched: AtomicBool::new(false),
            began: AtomicBool::new(false),
        }
    }

    /// Crash reports quote paths; the home folder in them becomes `~`.
    pub fn with_home(mut self, home: &Path) -> Health {
        self.home = Some(home.to_path_buf());
        self
    }

    /// The install id the sender was started with, so every event carries the same one even
    /// when the data folder can't keep it.
    pub fn with_install_id(mut self, install_id: String) -> Health {
        self.install_id = install_id;
        self
    }

    pub fn install_id(&self) -> &str {
        &self.install_id
    }

    pub fn facts(&self) -> &Facts {
        &self.facts
    }

    /// The app owns this launch: report the last run if it never quit, then mark this one.
    /// Only the launch that owns the app calls this; a second launch never touches the marker.
    pub fn begin_run(&self, reports_dir: &Path, now: SystemTime) {
        // A run that ended in a panic was sent as `$exception` then; it is no unclean exit.
        if let Some(LeftBehind::Crashed(crashed_build)) = unclean::left_behind(&self.data_dir) {
            let mut props = Map::new();
            if let Some(build) = crashed_build {
                props.insert("crashed_build".into(), build.into());
            }
            let report = unclean::newest_report(reports_dir, now)
                .filter(|(file, _)| !unclean::already_sent(&self.data_dir, file));
            if let Some((file, excerpt)) = report {
                let excerpt = report::without_home(&excerpt, self.home.as_deref());
                let excerpt = report::without_machine_ids(&excerpt);
                props.insert("crash_report_file".into(), file.into());
                props.insert("crash_report".into(), excerpt.into());
            }
            self.send("native_unclean_exit", props);
        }
        match unclean::mark(&self.data_dir, self.facts.build) {
            Ok(()) => self.began.store(true, Ordering::SeqCst),
            Err(err) => tracing::warn!("no health marker: {err}"),
        }
    }

    /// The run is ending in a panic (called from a panic hook): the marker says so, so the next
    /// launch doesn't count the panic again as an unclean exit. Nothing when this process never
    /// began the run (a second launch). Must not panic or block.
    pub fn note_panic(&self) {
        if self.began.load(Ordering::SeqCst) {
            let _ = unclean::mark_panicked(&self.data_dir, self.facts.build);
        }
    }

    /// The first window is ready: one `native_launch` per run.
    pub fn launched(&self) {
        if !self.launched.swap(true, Ordering::SeqCst) {
            self.send("native_launch", Map::new());
        }
    }

    /// The updater threw away `build` (ND-6): one `native_update_rejected`, with why (a
    /// short code such as `Download(ChecksumMismatch)`, never a path or a message).
    pub fn update_rejected(&self, build: u64, reason: &str) {
        let mut props = Map::new();
        props.insert("rejected_build".into(), build.into());
        props.insert("reason".into(), reason.into());
        self.send("native_update_rejected", props);
    }

    /// The app quits normally: this run is no crash.
    pub fn clean_quit(&self) {
        if self.began.swap(false, Ordering::SeqCst) {
            if let Err(err) = unclean::clear(&self.data_dir) {
                tracing::warn!("health marker stays: {err}");
            }
        }
        self.sender.flush();
    }

    fn send(&self, name: &str, props: Map<String, Value>) {
        if let Some(event) = report::shape(name, props, &self.facts, &self.install_id) {
            self.sender.send(event);
        }
    }
}

/// The install id kept in the data folder, made on first use: random, never the person's.
pub fn install_id(data_dir: &Path) -> String {
    let path = data_dir.join(INSTALL_ID);
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(id) = uuid::Uuid::parse_str(text.trim()) {
            return id.to_string();
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    let saved = std::fs::create_dir_all(data_dir).and_then(|()| std::fs::write(&path, &id));
    if let Err(err) = saved {
        tracing::warn!("install id not saved: {err}");
    }
    id
}
