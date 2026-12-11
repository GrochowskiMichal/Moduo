//! What a launch does about updates before its window (ND-7): finds an update ND-6 verified
//! and staged beside the app, to hand it to the supervisor at once, and deletes what earlier
//! runs left beside the app (cut-off downloads, staging folders, retained bundles). Only our
//! own `.<App>.app.update-*`, `.download-*` and `.install-*` names, and never while another
//! process holds the install lock (a supervisor mid-apply keeps the old app in its folder), and
//! never the old app a swap kept for the running build before that build drew its window.
//! Also the data-folder files the apply leaves for the app: the builds this Mac refused or
//! rolled back (`update-rejected`, ND-6's file) and the note a rollback leaves for the
//! reopened app.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use moduo_swap::InstallLock;

use crate::apply::Job;

/// Written into a staging folder once its app passed every check (ND-6); a folder without it
/// was cut off mid-way and is never applied.
pub const VERIFIED: &str = ".verified";
/// Builds this install refused or rolled back, one per line, in the data folder.
pub(crate) const REJECTED_FILE: &str = "update-rejected";
/// How many refused builds are remembered.
const REJECTED_KEPT: usize = 50;
/// The build a rollback put back, for the reopened app to say so once.
const ROLLED_BACK_FILE: &str = "update-rolled-back";

/// The install lock, looked for a little while: another process's `fork` holds a copy of the
/// lock for a moment before its `exec` closes it, which mustn't read as an install under way.
fn lock_soon(path: &Path, within: Duration) -> std::io::Result<Option<InstallLock>> {
    let until = Instant::now() + within;
    loop {
        match InstallLock::try_acquire(path)? {
            Some(lock) => return Ok(Some(lock)),
            None if Instant::now() >= until => return Ok(None),
            None => std::thread::sleep(Duration::from_millis(20)),
        }
    }
}

/// The builds this install refused or rolled back.
pub fn rejected_builds(data_dir: &Path) -> BTreeSet<u64> {
    std::fs::read_to_string(data_dir.join(REJECTED_FILE))
        .map(|text| text.lines().filter_map(|l| l.trim().parse().ok()).collect())
        .unwrap_or_default()
}

/// Keeps `builds` (the newest [`REJECTED_KEPT`]) as the refused builds.
pub(crate) fn remember_rejected(data_dir: &Path, builds: &BTreeSet<u64>) {
    let mut builds: Vec<u64> = builds.iter().copied().collect();
    let cut = builds.len().saturating_sub(REJECTED_KEPT);
    builds.drain(..cut);
    let text: String = builds.iter().map(|b| format!("{b}\n")).collect();
    let saved = std::fs::create_dir_all(data_dir)
        .and_then(|()| std::fs::write(data_dir.join(REJECTED_FILE), text));
    if let Err(err) = saved {
        tracing::warn!("refused updates not remembered: {err}");
    }
}

/// Marks `build` bad on this Mac: never offered again (ND-6 reads the same file).
pub fn mark_bad(data_dir: &Path, build: u64) {
    let mut builds = rejected_builds(data_dir);
    builds.insert(build);
    remember_rejected(data_dir, &builds);
}

/// Leaves the note that `build` was rolled back, for the reopened app.
pub fn note_rolled_back(data_dir: &Path, build: u64) {
    let saved = std::fs::create_dir_all(data_dir)
        .and_then(|()| std::fs::write(data_dir.join(ROLLED_BACK_FILE), format!("{build}\n")));
    if let Err(err) = saved {
        tracing::warn!("rollback note not written: {err}");
    }
}

/// The build a rollback put back since the last launch, once (the note is deleted).
pub fn take_rolled_back(data_dir: &Path) -> Option<u64> {
    let path = data_dir.join(ROLLED_BACK_FILE);
    let text = std::fs::read_to_string(&path).ok()?;
    let _ = std::fs::remove_file(&path);
    text.trim().parse().ok()
}

/// A value of an app's `Info.plist` (XML or binary), read with `plutil`.
pub(crate) fn plist_value(app: &Path, key: &str) -> Option<String> {
    let out = Command::new("/usr/bin/plutil")
        .args(["-extract", key, "raw", "-o", "-"])
        .arg(app.join("Contents/Info.plist"))
        .output()
        .ok()?;
    let value = String::from_utf8(out.stdout).ok()?.trim().to_owned();
    (out.status.success() && !value.is_empty()).then_some(value)
}

/// The one `.app` folder in `dir`, or `None`.
pub(crate) fn only_app(dir: &Path) -> Option<PathBuf> {
    let apps: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_dir() && p.extension().is_some_and(|e| e == "app"))
        .collect();
    match apps.as_slice() {
        [app] => Some(app.clone()),
        _ => None,
    }
}

/// `<bundle parent>/.<App>.app.install.lock`, the lock every installer of the app takes.
pub fn install_lock_path(bundle: &Path) -> Option<PathBuf> {
    let name = bundle.file_name()?.to_string_lossy().into_owned();
    Some(bundle.parent()?.join(format!(".{name}.install.lock")))
}

/// The app `dir` holds, when ND-6 verified it as `build` and its own `CFBundleVersion`
/// says so (after a swap cut off by power loss the folder holds the older app instead).
pub(crate) fn verified_app(dir: &Path, build: u64) -> Option<PathBuf> {
    let marked = std::fs::read_to_string(dir.join(VERIFIED)).ok()?;
    if marked.trim().parse::<u64>().ok()? != build {
        return None;
    }
    let app = only_app(dir)?;
    let version = plist_value(&app, "CFBundleVersion")?;
    (version.parse::<u64>().ok()? == build).then_some(app)
}

/// A folder ND-6 verified as `build` that holds an older app: the old app a swap to `build`
/// keeps until `build` proves ready (the supervisor stopped mid-wait, or a swap back failed).
fn retained_app(dir: &Path, build: u64) -> bool {
    let marked = std::fs::read_to_string(dir.join(VERIFIED))
        .ok()
        .and_then(|m| m.trim().parse::<u64>().ok());
    if marked != Some(build) {
        return false;
    }
    only_app(dir)
        .and_then(|app| plist_value(&app, "CFBundleVersion"))
        .and_then(|v| v.parse::<u64>().ok())
        .is_some_and(|older| older < build)
}

/// This build drew its window, so the old app a swap kept for it is no longer needed: deleted,
/// unless an install holds the lock or this build was marked bad (a swap back that failed; the
/// old app is then all there is to go back to).
pub fn release_retained(bundle: &Path, current_build: u64, data_dir: &Path) {
    let (Some(parent), Some(name), Some(lock_path)) = (
        bundle.parent(),
        bundle.file_name().map(|n| n.to_string_lossy().into_owned()),
        install_lock_path(bundle),
    ) else {
        return;
    };
    if rejected_builds(data_dir).contains(&current_build) {
        return;
    }
    let Ok(Some(_lock)) = lock_soon(&lock_path, Duration::from_secs(2)) else {
        return;
    };
    let dir = parent.join(format!(".{name}.update-{current_build}"));
    if retained_app(&dir, current_build) {
        tracing::info!(path = %dir.display(), "updates: this build is ready; deleting the kept old app");
        if let Err(err) = std::fs::remove_dir_all(&dir) {
            tracing::warn!("updates: the kept old app wasn't deleted: {err}");
        }
    }
}

/// What a launch goes on to do.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Launch {
    /// Open the window as usual.
    Run,
    /// Hand this update to the supervisor and quit before the window.
    Apply(Job),
}

/// Before the window (the launch owns the app): the newest verified update beside `bundle`
/// that is newer than `current_build` and not refused here, to apply now; everything else of
/// ours beside the app is deleted. Nothing is touched while the install lock is held.
pub fn at_launch(bundle: &Path, current_build: u64, data_dir: &Path) -> Launch {
    let (Some(parent), Some(name), Some(lock_path)) = (
        bundle.parent(),
        bundle.file_name().map(|n| n.to_string_lossy().into_owned()),
        install_lock_path(bundle),
    ) else {
        return Launch::Run;
    };
    let _lock = match lock_soon(&lock_path, Duration::from_millis(250)) {
        Ok(Some(lock)) => lock,
        Ok(None) => {
            tracing::info!("updates: an install is under way; nothing cleaned at launch");
            return Launch::Run;
        }
        Err(err) => {
            tracing::info!("updates: no install lock beside the app ({err})");
            return Launch::Run;
        }
    };
    let rejected = rejected_builds(data_dir);
    let prefix = format!(".{name}.");
    let mut best: Option<(u64, PathBuf)> = None;
    let mut sweep: Vec<PathBuf> = Vec::new();
    for entry in std::fs::read_dir(parent).into_iter().flatten().flatten() {
        let file_name = entry.file_name().to_string_lossy().into_owned();
        let Some(rest) = file_name.strip_prefix(&prefix) else {
            continue;
        };
        let path = entry.path();
        if let Some(build) = rest.strip_prefix("update-") {
            if build.parse() == Ok(current_build) && retained_app(&path, current_build) {
                // Kept until this build proves ready ([`release_retained`]).
                continue;
            }
            let usable = build
                .parse::<u64>()
                .ok()
                .filter(|b| *b > current_build && !rejected.contains(b))
                .filter(|b| verified_app(&path, *b).is_some());
            match usable {
                Some(b) if best.as_ref().is_none_or(|(top, _)| b > *top) => {
                    if let Some((_, older)) = best.replace((b, path)) {
                        sweep.push(older);
                    }
                }
                _ => sweep.push(path),
            }
        } else if rest.starts_with("download-") || rest.starts_with("install-") {
            sweep.push(path);
        }
    }
    for path in sweep {
        tracing::info!(path = %path.display(), "updates: deleting a leftover beside the app");
        let removed = if path.is_dir() {
            std::fs::remove_dir_all(&path)
        } else {
            std::fs::remove_file(&path)
        };
        if let Err(err) = removed {
            tracing::warn!(path = %path.display(), "updates: leftover not deleted: {err}");
        }
    }
    match best {
        Some((build, dir)) => Launch::Apply(Job {
            live: bundle.to_path_buf(),
            dir,
            build,
            after: Some(std::process::id()),
            data_dir: data_dir.to_path_buf(),
        }),
        None => Launch::Run,
    }
}
