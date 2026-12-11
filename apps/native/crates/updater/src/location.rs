//! Where the app lives (ND-8): a copy run translocated (macOS runs a quarantined app opened
//! from Downloads from a hidden read-only copy) or from the disk image can't update itself and
//! offers Move to Applications; one installed in a folder the person can't write can't either,
//! and falls back to the download line. Neither ever downloads an update.

use std::os::unix::process::CommandExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::Channel;

/// How long Not now holds before the Move question comes back.
pub const MOVE_SNOOZE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// The data folder's note of the last Not now (its Unix time in seconds).
const SNOOZE_FILE: &str = "move-not-now";

/// Where the running bundle is, as far as updating goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Location {
    /// In a folder the person can write: updates itself.
    Installed,
    /// Run from App Translocation's read-only copy (opened from Downloads).
    Translocated,
    /// Run from a mounted disk image (`/Volumes/…`).
    DiskImage,
    /// Installed in a folder the person can't write (an admin's copy for a standard user).
    ReadOnly,
}

impl Location {
    /// Whether updates may be downloaded and applied here.
    pub fn updatable(self) -> bool {
        self == Location::Installed
    }

    /// Whether the app asks to move itself to Applications.
    pub fn offers_move(self) -> bool {
        matches!(self, Location::Translocated | Location::DiskImage)
    }
}

/// Where `bundle` (the running `.app`) is: decided from its path, then whether the person can
/// write its folder (a probe file, removed at once).
pub fn locate(bundle: &Path) -> Location {
    let text = bundle.to_string_lossy();
    if text.contains("/AppTranslocation/") {
        return Location::Translocated;
    }
    if bundle.starts_with("/Volumes") {
        return Location::DiskImage;
    }
    match bundle.parent() {
        Some(folder) if folder_writable(folder) => Location::Installed,
        _ => Location::ReadOnly,
    }
}

/// Whether this process can create a file in `folder` (tried, then removed).
pub fn folder_writable(folder: &Path) -> bool {
    let probe = folder.join(format!(".moduo-write-probe-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Move's target: `system` (/Applications) when the person can write it, else
/// `<home>/Applications`, which needs no admin.
pub fn applications_dir(system: &Path, home: &Path) -> PathBuf {
    if folder_writable(system) {
        system.to_path_buf()
    } else {
        home.join("Applications")
    }
}

/// The download line's link: the channel's latest disk image.
pub fn download_url(server: &str, channel: Channel) -> String {
    format!(
        "{server}/download/native/{}/latest/Moduo-Native.dmg",
        channel.as_str()
    )
}

fn unix_secs(t: SystemTime) -> Option<u64> {
    t.duration_since(UNIX_EPOCH).ok().map(|d| d.as_secs())
}

/// Not now: the Move question stays away for [`MOVE_SNOOZE`] from `now`.
pub fn snooze_move(data_dir: &Path, now: SystemTime) {
    let Some(secs) = unix_secs(now) else {
        return;
    };
    let _ = std::fs::create_dir_all(data_dir);
    if let Err(err) = std::fs::write(data_dir.join(SNOOZE_FILE), format!("{secs}\n")) {
        tracing::warn!("updates: Not now not remembered: {err}");
    }
}

/// Whether a Not now still holds at `now` (a clock set back before it doesn't).
pub fn move_snoozed(data_dir: &Path, now: SystemTime) -> bool {
    let Some(at) = std::fs::read_to_string(data_dir.join(SNOOZE_FILE))
        .ok()
        .and_then(|t| t.trim().parse::<u64>().ok())
    else {
        return false;
    };
    let Some(now) = unix_secs(now) else {
        return false;
    };
    now >= at && now - at <= MOVE_SNOOZE.as_secs()
}

/// Forgets a Not now (Move was chosen).
pub fn clear_move_snooze(data_dir: &Path) {
    let _ = std::fs::remove_file(data_dir.join(SNOOZE_FILE));
}

/// Copies `bundle` into `folder` (made when missing) and returns the copy. It goes to a hidden
/// sibling first (`ditto --noqtn`: no quarantine, so the copy isn't translocated again), then
/// takes the name in one step, swapping out an older copy whole.
pub fn move_into(bundle: &Path, folder: &Path) -> Result<PathBuf, String> {
    let name = bundle
        .file_name()
        .ok_or_else(|| format!("{} has no name", bundle.display()))?
        .to_string_lossy()
        .into_owned();
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let dest = folder.join(&name);
    let temp = folder.join(format!(".{name}.moving-{}", std::process::id()));
    let result = copy_then_place(bundle, &temp, &dest);
    if temp.exists() {
        let _ = std::fs::remove_dir_all(&temp);
    }
    result.map(|()| dest)
}

fn copy_then_place(bundle: &Path, temp: &Path, dest: &Path) -> Result<(), String> {
    if temp.exists() {
        std::fs::remove_dir_all(temp).map_err(|e| e.to_string())?;
    }
    let out = Command::new("/usr/bin/ditto")
        .arg("--noqtn")
        .arg(bundle)
        .arg(temp)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_owned());
    }
    if dest.symlink_metadata().is_ok() {
        // The old copy ends up at `temp`, which the caller removes.
        moduo_swap::exchange(temp, dest).map_err(|e| e.to_string())
    } else {
        std::fs::rename(temp, dest).map_err(|e| e.to_string())
    }
}

/// Opens `app` (`open -n`) once process `pid` has exited (at most 30 s), from a detached
/// shell, so the copy doesn't find this app still holding the single-instance lock.
pub fn open_after_exit(pid: u32, app: &Path) -> std::io::Result<()> {
    Command::new("/bin/sh")
        .arg("-c")
        .arg(
            "i=0; while kill -0 \"$1\" 2>/dev/null && [ $i -lt 150 ]; do sleep 0.2; i=$((i+1)); done; exec /usr/bin/open -n \"$2\"",
        )
        .arg("moduo-move")
        .arg(pid.to_string())
        .arg(app)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map(drop)
}
