//! A run that never quit: the marker it leaves and the crash report macOS wrote for it.

use std::time::Duration;

/// Set in the data folder while the app runs; still there at launch means the last run crashed.
pub const MARKER: &str = "health.running";
/// How much of a crash report is sent.
pub const EXCERPT_LIMIT: usize = 64 * 1024;
/// A crash report older than this is not the last run's.
pub const MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
