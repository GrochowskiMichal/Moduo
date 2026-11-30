//! The channel's bundle state (`state.json`) and bad builds (`bad-builds.json`).
//!
//! Kept in two files on purpose: an unreadable `state.json` resets to the
//! built-in UI, but the bad-build list must survive that, so a build that
//! failed its health check is never served again on this install.

use std::collections::BTreeSet;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// Which OTA builds this install serves and how far it trusts them.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BundleState {
    /// The OTA build served at launch; `None` serves the built-in UI.
    pub active: Option<u64>,
    /// The acknowledged OTA build that was active before `active`: the first
    /// place a health revert goes back to.
    pub previous: Option<u64>,
    /// A downloaded, verified build waiting for an apply moment (SF-5 sets it).
    pub pending: Option<u64>,
    /// Builds whose UI called `bundle_ack` at least once on this install.
    pub acked: BTreeSet<u64>,
    /// Launches in a row that served `active` before it was ever acknowledged.
    pub unacked_launches: u32,
}

impl BundleState {
    /// Record `bundle_ack(build)`: only the active build can be acknowledged.
    /// Adds it to `acked`, resets `unacked_launches`, and returns true; any
    /// other build changes nothing and returns false.
    pub fn ack(&mut self, build: u64) -> bool {
        if self.active != Some(build) {
            return false;
        }
        self.acked.insert(build);
        self.unacked_launches = 0;
        true
    }

    /// True when `build` has been acknowledged on this install.
    pub fn is_acked(&self, build: u64) -> bool {
        self.acked.contains(&build)
    }
}

/// Read `state.json` from the channel directory; missing or unreadable is the
/// default (serve the built-in UI).
pub fn load_state(dir: &Path) -> BundleState {
    load(dir, super::STATE_FILE)
}

/// Write `state.json` atomically (a temporary file, then a rename), creating
/// the directory when needed. No temporary file is left behind.
pub fn save_state(dir: &Path, state: &BundleState) -> io::Result<()> {
    save(dir, super::STATE_FILE, state)
}

/// Read `bad-builds.json` (a JSON array of builds); missing or unreadable is empty.
pub fn load_bad(dir: &Path) -> BTreeSet<u64> {
    load(dir, super::BAD_BUILDS_FILE)
}

/// Write `bad-builds.json` atomically, as [`save_state`] does.
pub fn save_bad(dir: &Path, bad: &BTreeSet<u64>) -> io::Result<()> {
    save(dir, super::BAD_BUILDS_FILE, bad)
}

/// Missing is the default. A file that can't be read or decoded is the default
/// too (the built-in UI is always safe), but it is logged and moved aside to
/// `<name>.corrupt` first, so the next save never silently replaces it.
fn load<T: for<'de> Deserialize<'de> + Default>(dir: &Path, name: &str) -> T {
    let path = dir.join(name);
    let bytes = match std::fs::read(&path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return T::default(),
        Err(e) => {
            eprintln!("[bundle] reading {} failed: {e}", path.display());
            return T::default();
        }
    };
    match serde_json::from_slice(&bytes) {
        Ok(value) => value,
        Err(e) => {
            eprintln!("[bundle] {} is corrupt ({e}); moved aside", path.display());
            let _ = std::fs::rename(&path, dir.join(format!("{name}.corrupt")));
            T::default()
        }
    }
}

fn save<T: Serialize>(dir: &Path, name: &str, value: &T) -> io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join(format!("{name}.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(value)?)?;
    std::fs::rename(&tmp, dir.join(name))
}

#[cfg(test)]
#[path = "state.test.rs"]
mod tests;
