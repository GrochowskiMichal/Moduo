//! Crash and launch health (ND-2, specs/native-distribution.md): a release build reports panics
//! to PostHog Error Tracking, one `native_launch` per launch that reaches its window, and a hard
//! crash on the next launch as `native_unclean_exit`. Every event is personless: its distinct id
//! is a random install id kept in the data folder, never the person or the workspace.

pub mod baked;
pub mod report;
pub mod unclean;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use serde_json::{Map, Value};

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
        unimplemented!()
    }
}

impl Sender for Recorder {
    fn send(&self, _event: HealthEvent) {
        unimplemented!()
    }
}

/// This install's health reporting.
pub struct Health {
    _data_dir: PathBuf,
}

impl Health {
    pub fn new(_data_dir: &Path, _facts: Facts, _sender: Arc<dyn Sender>) -> Health {
        unimplemented!()
    }

    /// Crash reports quote paths; the home folder in them becomes `~`.
    pub fn with_home(self, _home: &Path) -> Health {
        unimplemented!()
    }

    pub fn install_id(&self) -> &str {
        unimplemented!()
    }

    /// The app owns this launch: report the last run if it never quit, then mark this one.
    pub fn begin_run(&self, _reports_dir: &Path, _now: SystemTime) {
        unimplemented!()
    }

    /// The first window is ready: one `native_launch` per run.
    pub fn launched(&self) {
        unimplemented!()
    }

    /// The app quits normally: this run is no crash.
    pub fn clean_quit(&self) {
        unimplemented!()
    }
}
