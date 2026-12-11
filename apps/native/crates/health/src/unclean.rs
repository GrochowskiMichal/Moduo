//! A run that never quit: the marker it leaves and the crash report macOS wrote for it.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Set in the data folder while the app runs; still there at launch means the last run crashed.
/// It holds the build that set it, so the crash counts against that build.
pub const MARKER: &str = "health.running";
/// How much of a crash report is sent (`.ips` files run to megabytes).
pub const EXCERPT_LIMIT: usize = 64 * 1024;
/// A crash report older than this is not the last run's.
pub const MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// What macOS names this app's crash reports: `moduo-app-<date>-<time>.ips`.
const REPORT_PREFIX: &str = "moduo-app-";
const REPORT_SUFFIX: &str = ".ips";

/// Where macOS writes crash reports for this person.
pub fn reports_dir(home: &Path) -> PathBuf {
    home.join("Library/Logs/DiagnosticReports")
}

/// The build in a marker left behind, or None when there is no marker.
pub fn left_behind(data_dir: &Path) -> Option<Option<u64>> {
    let text = fs::read_to_string(data_dir.join(MARKER)).ok()?;
    Some(text.trim().parse().ok())
}

/// Marks this run as running.
pub fn mark(data_dir: &Path, build: u64) -> std::io::Result<()> {
    fs::create_dir_all(data_dir)?;
    fs::write(data_dir.join(MARKER), build.to_string())
}

/// This run quit normally.
pub fn clear(data_dir: &Path) -> std::io::Result<()> {
    match fs::remove_file(data_dir.join(MARKER)) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err),
        _ => Ok(()),
    }
}

/// The newest crash report for this app from the last [`MAX_AGE`]: its file name and its first
/// [`EXCERPT_LIMIT`] bytes as text.
pub fn newest_report(dir: &Path, now: SystemTime) -> Option<(String, String)> {
    let newest = fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            if !name.starts_with(REPORT_PREFIX) || !name.ends_with(REPORT_SUFFIX) {
                return None;
            }
            let meta = entry.metadata().ok()?;
            let modified = meta.modified().ok()?;
            let age = now.duration_since(modified).unwrap_or(Duration::ZERO);
            (meta.is_file() && age <= MAX_AGE).then_some((modified, name, entry.path()))
        })
        .max_by_key(|(modified, ..)| *modified)?;
    let (_, name, path) = newest;
    let mut bytes = Vec::with_capacity(EXCERPT_LIMIT);
    fs::File::open(path)
        .ok()?
        .take(EXCERPT_LIMIT as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    Some((name, String::from_utf8_lossy(&bytes).into_owned()))
}
