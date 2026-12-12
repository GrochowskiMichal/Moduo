//! Applying a staged update (ND-7, specs/native-distribution.md AC8 and "Apply protocol"):
//! Rune's install protocol (`scripts/mac-app.md`, `mac_app_install.py`) in Rust. The app
//! opens itself again as the supervisor, `moduo-app --apply-update <job>` in its own Launch
//! Services instance (a child process would die with the app, ND-10), and quits normally
//! (never forced). The supervisor starts from the installed path; its file moves with
//! the old app into the staging folder at the swap, and it runs on from there. The supervisor takes the install lock, waits for the old process to
//! exit, swaps the staged app with the installed one in one `renamex_np(RENAME_SWAP)` (the
//! old app now waits in the staging folder), opens the new one with its own `RUNE_READY_DIR`
//! and waits up to 15 s for its Rune ready receipt (`<bundle id>.<pid>`, JSON naming both).
//! Ready: the old app is deleted. Not ready: the new app is asked to quit, the old one is
//! swapped back and reopened, the build is marked bad on this Mac and a note tells the
//! reopened app to say so.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use moduo_swap::{exchange, InstallLock};
use serde::Deserialize;

use crate::launch::{install_lock_path, mark_bad, note_rolled_back, plist_value, verified_app};

/// The flag that runs the app's binary as the supervisor.
pub const APPLY_FLAG: &str = "--apply-update";
/// How long the new app has to report ready.
pub const READY_TIMEOUT: Duration = Duration::from_secs(15);
/// How long the old app has to quit (its prefs flush included) before the supervisor gives up
/// without touching anything.
const OLD_QUIT_WAIT: Duration = Duration::from_secs(60);
/// How long the supervisor waits for another installer's lock.
const LOCK_WAIT: Duration = Duration::from_secs(30);
const POLL: Duration = Duration::from_millis(50);

/// One apply, as the supervisor's arguments carry it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Job {
    /// The installed app.
    pub live: PathBuf,
    /// The staging folder (`.<App>.app.update-<build>`) holding the new app.
    pub dir: PathBuf,
    pub build: u64,
    /// The old app's process, to wait for before the swap.
    pub after: Option<u32>,
    /// The app's data folder: the refused builds and the rollback note.
    pub data_dir: PathBuf,
}

impl Job {
    /// The arguments after [`APPLY_FLAG`].
    pub fn to_args(&self) -> Vec<OsString> {
        let mut args: Vec<OsString> = vec![
            "--live".into(),
            self.live.clone().into(),
            "--dir".into(),
            self.dir.clone().into(),
            "--build".into(),
            self.build.to_string().into(),
            "--data-dir".into(),
            self.data_dir.clone().into(),
        ];
        if let Some(pid) = self.after {
            args.extend(["--after".into(), pid.to_string().into()]);
        }
        args
    }

    /// Reads [`Job::to_args`]'s output back.
    pub fn from_args(args: impl IntoIterator<Item = OsString>) -> Result<Job, String> {
        let (mut live, mut dir, mut build, mut after, mut data_dir) =
            (None, None, None, None, None);
        let mut args = args.into_iter();
        while let Some(flag) = args.next() {
            let value = args
                .next()
                .ok_or_else(|| format!("{} needs a value", flag.to_string_lossy()))?;
            let number = |v: &OsString| v.to_str().and_then(|v| v.parse::<u64>().ok());
            match flag.to_str() {
                Some("--live") => live = Some(PathBuf::from(value)),
                Some("--dir") => dir = Some(PathBuf::from(value)),
                Some("--data-dir") => data_dir = Some(PathBuf::from(value)),
                Some("--build") => build = Some(number(&value).ok_or("--build: not a number")?),
                Some("--after") => {
                    let pid = number(&value).and_then(|p| u32::try_from(p).ok());
                    after = Some(pid.ok_or("--after: not a pid")?);
                }
                _ => return Err(format!("unknown argument {}", flag.to_string_lossy())),
            }
        }
        Ok(Job {
            live: live.ok_or("--live is missing")?,
            dir: dir.ok_or("--dir is missing")?,
            build: build.ok_or("--build is missing")?,
            after,
            data_dir: data_dir.ok_or("--data-dir is missing")?,
        })
    }
}

/// Opens and quits apps for the supervisor: Launch Services in the app ([`OpenLauncher`]),
/// a fake in tests.
pub trait Launcher {
    /// Opens a new instance of `app` with `RUNE_READY_DIR=ready_dir` (and
    /// `RUNE_RELAUNCH_AFTER=after`, so it waits for that process instead of handing over to it).
    fn open(&self, app: &Path, ready_dir: &Path, after: Option<u32>) -> std::io::Result<()>;
    /// Asks every running copy of `app` to quit (never forced) and waits a little; true once
    /// none runs.
    fn quit(&self, app: &Path) -> bool;
}

/// How an apply ended.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Applied {
    /// The new app is live and ready; the old one is gone.
    Ready { pid: u32 },
    /// The new app never got ready: the old one is back (and reopened unless the new one
    /// refused to quit), and the build is marked bad.
    RolledBack { reason: String },
}

/// Why an apply stopped. Except for [`ApplyError::Restore`], nothing was swapped.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ApplyError {
    /// Another installer holds the lock.
    Busy,
    /// The old app didn't quit in time (it is never forced).
    OldStillRunning(u32),
    /// The staging folder holds no verified app of this build.
    NotStaged,
    /// The volume refused the atomic swap (one that can't do `RENAME_SWAP`).
    Swap(String),
    Io(String),
    /// Swapping back failed: the installed path holds the new app, the old one is kept at the
    /// path given.
    Restore {
        retained: PathBuf,
        why: String,
    },
}

impl std::fmt::Display for ApplyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        std::fmt::Debug::fmt(self, f)
    }
}

impl std::error::Error for ApplyError {}

/// Whether process `pid` runs (a zombie counts as gone). When `ps` can't be asked, it
/// counts as running: nothing is swapped under an app that may not have quit.
pub fn alive(pid: u32) -> bool {
    let Ok(out) = Command::new("/bin/ps")
        .args(["-o", "stat=", "-p"])
        .arg(pid.to_string())
        .output()
    else {
        return true;
    };
    let stat = String::from_utf8_lossy(&out.stdout);
    let stat = stat.trim();
    out.status.success() && !stat.is_empty() && !stat.starts_with('Z')
}

fn wait_until(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let until = Instant::now() + limit;
    loop {
        if done() {
            return true;
        }
        if Instant::now() >= until {
            return false;
        }
        std::thread::sleep(POLL);
    }
}

#[derive(Deserialize)]
struct Receipt {
    pid: u32,
    bundle_id: String,
}

/// The pid of a live process whose receipt in `dir` names it and `bundle_id`.
fn ready_pid(dir: &Path, bundle_id: &str) -> Option<u32> {
    let prefix = format!("{bundle_id}.");
    std::fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        let name = entry.file_name().to_string_lossy().into_owned();
        let pid: u32 = name.strip_prefix(&prefix)?.parse().ok()?;
        let text = std::fs::read_to_string(entry.path()).ok()?;
        let receipt: Receipt = serde_json::from_str(text.trim()).ok()?;
        (receipt.pid == pid && receipt.bundle_id == bundle_id && alive(pid)).then_some(pid)
    })
}

/// A fresh folder for one launch's receipt, so a stale receipt (or a reused pid) can't count.
fn ready_dir(data_dir: &Path, build: u64) -> std::io::Result<PathBuf> {
    let root = data_dir.join("ready");
    std::fs::create_dir_all(&root)?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let dir = root.join(format!("{build}-{}-{nanos}", std::process::id()));
    std::fs::create_dir(&dir)?;
    Ok(dir)
}

/// Runs `job`: see the module docs. `ready_timeout` is [`READY_TIMEOUT`] in the app.
pub fn apply(
    job: &Job,
    launcher: &impl Launcher,
    ready_timeout: Duration,
) -> Result<Applied, ApplyError> {
    let lock = install_lock_path(&job.live)
        .ok_or(ApplyError::NotStaged)
        .and_then(|path| take_lock(&path));
    let _lock = match lock {
        Ok(lock) => lock,
        Err(err) => return Err(unchanged(job, launcher, err)),
    };
    let (staged, bundle_id, receipts) = match prepare(job) {
        Ok(prepared) => prepared,
        Err(err) => return Err(unchanged(job, launcher, err)),
    };
    if let Err(err) = exchange(&staged, &job.live) {
        let _ = std::fs::remove_dir_all(&receipts);
        return Err(unchanged(job, launcher, ApplyError::Swap(err.to_string())));
    }
    tracing::info!(build = job.build, "update swapped in; opening it");
    // From here `staged` holds the old app: kept until the new one is ready or the old one
    // is back.
    let opened = launcher.open(&job.live, &receipts, job.after);
    let ready = match &opened {
        Ok(()) => {
            let mut pid = None;
            wait_until(ready_timeout, || {
                pid = ready_pid(&receipts, &bundle_id);
                pid.is_some()
            });
            pid
        }
        Err(_) => None,
    };
    let _ = std::fs::remove_dir_all(&receipts);
    if let Some(pid) = ready {
        tracing::info!(build = job.build, pid, "update ready; deleting the old app");
        if let Err(err) = std::fs::remove_dir_all(&job.dir) {
            tracing::warn!("the old app wasn't deleted: {err}");
        }
        return Ok(Applied::Ready { pid });
    }
    let reason = match opened {
        Err(err) => format!("couldn't open it: {err}"),
        Ok(()) => format!("not ready within {} s", ready_timeout.as_secs()),
    };
    tracing::warn!(
        build = job.build,
        "update {reason}; putting the old app back"
    );
    roll_back(job, launcher, &staged, reason)
}

/// The install lock, waiting up to [`LOCK_WAIT`] for another installer.
fn take_lock(path: &Path) -> Result<InstallLock, ApplyError> {
    let mut lock = None;
    let mut failed = None;
    wait_until(LOCK_WAIT, || match InstallLock::try_acquire(path) {
        Ok(Some(held)) => {
            lock = Some(held);
            true
        }
        Ok(None) => false,
        Err(err) => {
            failed = Some(err);
            true
        }
    });
    match (lock, failed) {
        (Some(lock), _) => Ok(lock),
        (None, Some(err)) => Err(ApplyError::Io(err.to_string())),
        (None, None) => Err(ApplyError::Busy),
    }
}

/// Before the swap: the old app has quit, the staged app is verified; its bundle id and a fresh
/// receipt folder.
fn prepare(job: &Job) -> Result<(PathBuf, String, PathBuf), ApplyError> {
    if let Some(pid) = job.after {
        if !wait_until(OLD_QUIT_WAIT, || !alive(pid)) {
            return Err(ApplyError::OldStillRunning(pid));
        }
    }
    let staged = verified_app(&job.dir, job.build).ok_or(ApplyError::NotStaged)?;
    let bundle_id = plist_value(&staged, "CFBundleIdentifier").ok_or(ApplyError::NotStaged)?;
    let receipts =
        ready_dir(&job.data_dir, job.build).map_err(|e| ApplyError::Io(e.to_string()))?;
    Ok((staged, bundle_id, receipts))
}

/// Nothing was swapped. The old app quit for this, so it is opened again (unless it never
/// quit), and a build that can't be applied here (no verified app in its folder, a volume that
/// refuses the swap) is marked bad and deleted, so no launch hands it over again.
fn unchanged(job: &Job, launcher: &impl Launcher, err: ApplyError) -> ApplyError {
    tracing::warn!(
        build = job.build,
        "update not applied, nothing changed: {err}"
    );
    if matches!(err, ApplyError::OldStillRunning(_)) {
        return err;
    }
    if matches!(err, ApplyError::NotStaged | ApplyError::Swap(_)) {
        mark_bad(&job.data_dir, job.build);
        let _ = std::fs::remove_dir_all(&job.dir);
    }
    if job.after.is_some() {
        let receipts = ready_dir(&job.data_dir, job.build).unwrap_or_else(|_| std::env::temp_dir());
        if let Err(open) = launcher.open(&job.live, &receipts, None) {
            tracing::warn!("the app wasn't reopened: {open}");
        }
    }
    err
}

fn roll_back(
    job: &Job,
    launcher: &impl Launcher,
    staged: &Path,
    reason: String,
) -> Result<Applied, ApplyError> {
    // Marked first: should the swap back fail, the build is still never offered again, and a
    // launch keeps the old app it holds (`launch::release_retained`).
    mark_bad(&job.data_dir, job.build);
    // Asked, never forced: one that refuses keeps running, but the old app goes back anyway.
    let quit = launcher.quit(&job.live);
    if let Err(err) = exchange(staged, &job.live) {
        return Err(ApplyError::Restore {
            retained: staged.to_path_buf(),
            why: err.to_string(),
        });
    }
    note_rolled_back(&job.data_dir, job.build);
    if quit {
        let reopen = ready_dir(&job.data_dir, job.build)
            .and_then(|receipts| launcher.open(&job.live, &receipts, None));
        if let Err(err) = reopen {
            tracing::warn!("the old app wasn't reopened: {err}");
        }
    } else {
        tracing::warn!(
            build = job.build,
            "the failed update refused to quit; the old app is back but not reopened"
        );
    }
    if let Err(err) = std::fs::remove_dir_all(&job.dir) {
        tracing::warn!("the failed update wasn't deleted: {err}");
    }
    Ok(Applied::RolledBack { reason })
}

/// The real Mac: `open -n` through Launch Services, and Cocoa's terminate to ask an app to
/// quit, as Rune's installer does.
#[derive(Clone, Copy, Debug, Default)]
pub struct OpenLauncher;

/// The JXA Rune's installer uses: terminate one app by pid, politely.
const TERMINATE: &str = "ObjC.import('AppKit');
function run(a) {
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(a[0]));
  if (!app || app.isNil()) return 'gone';
  return app.terminate ? 'yes' : 'no';
}";
/// How long a running copy has to quit once asked.
const QUIT_WAIT: Duration = Duration::from_secs(10);

/// The pids running `exe`, but this one: the supervisor runs the same binary (moved with the
/// old app, but `ps` still names the path it started from).
fn running(exe: &Path) -> Vec<u32> {
    let Ok(out) = Command::new("/bin/ps")
        .args(["-axo", "pid=,command="])
        .output()
    else {
        return Vec::new();
    };
    let exe = exe.to_string_lossy();
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let (pid, command) = line.trim_start().split_once(' ')?;
            let command = command.trim_start();
            (command == exe || command.starts_with(&format!("{exe} ")))
                .then(|| pid.parse().ok())
                .flatten()
        })
        .filter(|pid| *pid != std::process::id())
        .collect()
}

impl Launcher for OpenLauncher {
    fn open(&self, app: &Path, ready_dir: &Path, after: Option<u32>) -> std::io::Result<()> {
        let mut cmd = Command::new("/usr/bin/open");
        cmd.arg("-n")
            .arg("--env")
            .arg(format!("RUNE_READY_DIR={}", ready_dir.display()));
        if let Some(pid) = after {
            cmd.arg("--env").arg(format!("RUNE_RELAUNCH_AFTER={pid}"));
        }
        let status = cmd.arg(app).status()?;
        if status.success() {
            Ok(())
        } else {
            Err(std::io::Error::other(format!(
                "open -n exited with {status}"
            )))
        }
    }

    fn quit(&self, app: &Path) -> bool {
        let Some(exe) = plist_value(app, "CFBundleExecutable") else {
            return true;
        };
        let exe = app.join("Contents/MacOS").join(exe);
        for pid in running(&exe) {
            let asked = Command::new("/usr/bin/osascript")
                .args(["-l", "JavaScript", "-e", TERMINATE])
                .arg(pid.to_string())
                .output();
            if let Err(err) = asked {
                tracing::warn!(pid, "couldn't ask the app to quit: {err}");
            }
        }
        wait_until(QUIT_WAIT, || running(&exe).is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn running_leaves_out_the_supervisor_itself() {
        // This test binary stands in for the supervisor: it runs the app's own executable.
        let exe = std::env::current_exe().unwrap();
        assert!(!running(&exe).contains(&std::process::id()));
        let mut other = Command::new("/bin/sleep").arg("2").spawn().unwrap();
        let found = running(Path::new("/bin/sleep"));
        let _ = other.kill();
        let _ = other.wait();
        assert!(found.contains(&other.id()), "another copy is found");
    }

    #[test]
    fn a_process_that_is_gone_is_not_alive() {
        assert!(alive(std::process::id()));
        assert!(!alive(4_000_000));
    }
}
