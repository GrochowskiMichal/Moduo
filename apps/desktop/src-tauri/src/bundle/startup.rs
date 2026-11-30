//! Which UI a launch serves, and the health revert. Pure decisions over the
//! channel's state; `host.rs` does the I/O.
//!
//! Health (AC9): a build that has never called `bundle_ack` is on probation.
//! It has [`super::ACK_TIMEOUT`] after loading to acknowledge
//! ([`revert_after_missed_ack`]), and [`super::MAX_UNACKED_LAUNCHES`] launches
//! in a row ([`select`]); after that it is marked bad and the shell goes back to
//! the previous acknowledged build, else the built-in UI. A bad build is never
//! served again on this install. Once acknowledged, a build is trusted.

use std::collections::BTreeSet;
use std::path::Path;

use super::completion::CompletionRecord;
use super::manifest::Manifest;
use super::state::BundleState;
use super::{keys, Channel, MAX_UNACKED_LAUNCHES};

/// Why a bundle directory is not served.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejection {
    /// The build directory doesn't exist.
    Missing,
    /// `manifest.json` is missing, unreadable, or not a valid manifest.
    ManifestInvalid,
    /// No key for the channel, or `manifest.sig` is missing or doesn't verify.
    SignatureInvalid,
    /// The manifest names another channel.
    WrongChannel,
    /// The manifest names another build than its directory.
    BuildMismatch,
    /// `complete.json` is missing, malformed, names another build, or lists an unsafe path.
    ExtractionIncomplete,
    /// A file the completion record lists is missing or changed size.
    FilesMissing,
    /// Not newer than the built-in UI (or, for a pending build, than the active one).
    NotNewer,
    /// Its `minNativeApi` is above this shell's `NATIVE_API`.
    NeedsNewerNative,
    /// It failed a health check on this install.
    MarkedBad,
    /// It never acknowledged within its launches or its 30 seconds.
    Unacknowledged,
}

/// What a valid bundle directory reports about itself.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Inspection {
    pub build: u64,
    pub min_native_api: u32,
    pub version: String,
}

/// What startup decisions need besides the state.
pub struct Env<'a> {
    /// The built-in UI's build (`BuiltinManifest::build_of`).
    pub builtin_build: u64,
    /// This shell's `NATIVE_API`.
    pub native_api: u32,
    /// Checks one build's directory ([`inspect_dir`] in the app; a fake in tests).
    pub inspect: &'a dyn Fn(u64) -> Result<Inspection, Rejection>,
}

/// What a launch serves, and what to persist and clean up.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StartupOutcome {
    /// The OTA build to serve; `None` serves the built-in UI.
    pub serve: Option<u64>,
    /// The state to persist before the first document loads.
    pub state: BundleState,
    /// The bad builds to persist.
    pub bad: BTreeSet<u64>,
    /// `serve` has never acknowledged: start the 30-second ack timer.
    pub probation: bool,
    /// Build directories to delete, ascending.
    pub remove: Vec<u64>,
    /// Every build startup refused, with why, in the order decided.
    pub rejections: Vec<(u64, Rejection)>,
}

/// The state after a health revert.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Revert {
    pub serve: Option<u64>,
    pub state: BundleState,
    pub bad: BTreeSet<u64>,
}

/// Choose what this launch serves. A build is *usable* when it isn't bad, its
/// directory inspects clean, it is newer than the built-in UI and its
/// `minNativeApi` is met. In order:
///
/// 1. **Health.** An unacknowledged `active` with `unacked_launches >=`
///    [`super::MAX_UNACKED_LAUNCHES`] is marked bad (`Unacknowledged`) and dropped.
/// 2. **Pending.** `pending` is always cleared. A usable pending build newer
///    than the (remaining) active one becomes active, with `unacked_launches`
///    0; the old active becomes `previous` when it is usable and acknowledged,
///    else `previous` stays. A pending build that isn't usable, or not newer
///    than the active one (`NotNewer`), is refused.
/// 3. **Active.** An active build that isn't usable is refused and dropped.
/// 4. **Previous.** With no active build left, an acknowledged, usable
///    `previous` becomes active (and `previous` is cleared); otherwise the
///    built-in UI is served and `previous` is cleared.
/// 5. **Probation.** Serving an unacknowledged build sets `probation` and
///    adds one to `unacked_launches`; otherwise `unacked_launches` is 0.
/// 6. **Cleanup.** Every build in `on_disk` other than `active` and `previous`
///    is removed; `acked` keeps only those two.
pub fn select(state: &BundleState, bad: &BTreeSet<u64>, on_disk: &[u64], env: &Env<'_>) -> StartupOutcome {
    let mut bad = bad.clone();
    let mut rejections = Vec::new();
    let mut active = state.active;
    let mut previous = state.previous;
    let mut unacked = state.unacked_launches;

    if let Some(a) = active.filter(|&a| !state.is_acked(a) && unacked >= MAX_UNACKED_LAUNCHES) {
        bad.insert(a);
        rejections.push((a, Rejection::Unacknowledged));
        active = None;
    }

    if let Some(p) = state.pending {
        let not_newer = active.is_some_and(|a| p <= a);
        match usable(p, &bad, env).and(if not_newer { Err(Rejection::NotNewer) } else { Ok(()) }) {
            Ok(()) => {
                if let Some(a) = active.filter(|&a| state.is_acked(a) && usable(a, &bad, env).is_ok()) {
                    previous = Some(a);
                }
                active = Some(p);
                unacked = 0;
            }
            Err(r) => rejections.push((p, r)),
        }
    }

    if let Some(a) = active {
        if let Err(r) = usable(a, &bad, env) {
            rejections.push((a, r));
            active = None;
        }
    }

    if active.is_none() {
        if let Some(p) = previous.filter(|&p| state.is_acked(p)) {
            match usable(p, &bad, env) {
                Ok(()) => active = Some(p),
                Err(r) => rejections.push((p, r)),
            }
        }
        previous = None;
    }

    let probation = active.is_some_and(|a| !state.is_acked(a));
    let keep = |b: &u64| Some(*b) == active || Some(*b) == previous;
    let mut remove: Vec<u64> = on_disk.iter().copied().filter(|b| !keep(b)).collect();
    remove.sort_unstable();
    remove.dedup();
    StartupOutcome {
        serve: active,
        state: BundleState {
            active,
            previous,
            pending: None,
            acked: state.acked.iter().copied().filter(keep).collect(),
            unacked_launches: if probation { unacked + 1 } else { 0 },
        },
        bad,
        probation,
        remove,
        rejections,
    }
}

/// Why `build` can't be served, if it can't: bad, its directory, not newer
/// than the built-in UI, or a too-new `minNativeApi`.
fn usable(build: u64, bad: &BTreeSet<u64>, env: &Env<'_>) -> Result<(), Rejection> {
    if bad.contains(&build) {
        return Err(Rejection::MarkedBad);
    }
    let inspection = (env.inspect)(build)?;
    if build <= env.builtin_build {
        return Err(Rejection::NotNewer);
    }
    if inspection.min_native_api > env.native_api {
        return Err(Rejection::NeedsNewerNative);
    }
    Ok(())
}

/// The 30-second ack timer fired for `build`. `None` when nothing is to be
/// done: `build` is no longer the active build, or it acknowledged meanwhile.
/// Otherwise `build` is marked bad, and an acknowledged, usable `previous`
/// becomes active (else the built-in UI); `previous` is cleared and
/// `unacked_launches` is 0.
pub fn revert_after_missed_ack(
    state: &BundleState,
    bad: &BTreeSet<u64>,
    build: u64,
    env: &Env<'_>,
) -> Option<Revert> {
    if state.active != Some(build) || state.is_acked(build) {
        return None;
    }
    let mut bad = bad.clone();
    bad.insert(build);
    let serve = state.previous.filter(|&p| state.is_acked(p) && usable(p, &bad, env).is_ok());
    let state = BundleState { active: serve, previous: None, unacked_launches: 0, ..state.clone() };
    Some(Revert { serve, state, bad })
}

/// Inspect `<channel dir>/<build>/`, checking in this order:
/// the directory exists (`Missing`); `manifest.json` parses (`ManifestInvalid`);
/// a key exists and `manifest.sig` verifies over the manifest's exact bytes
/// (`SignatureInvalid`); the manifest's channel (`WrongChannel`) and build
/// (`BuildMismatch`); `complete.json` parses and names the same build
/// (`ExtractionIncomplete`); then `CompletionRecord::check` over `site/`.
pub fn inspect_dir(
    dir: &Path,
    build: u64,
    channel: Channel,
    key: Option<&[u8; 32]>,
) -> Result<Inspection, Rejection> {
    if !dir.is_dir() {
        return Err(Rejection::Missing);
    }
    let bytes = std::fs::read(dir.join(super::MANIFEST_FILE)).map_err(|_| Rejection::ManifestInvalid)?;
    let manifest = Manifest::parse(&bytes).ok_or(Rejection::ManifestInvalid)?;
    let signature = std::fs::read(dir.join(super::SIGNATURE_FILE)).unwrap_or_default();
    if !key.is_some_and(|k| keys::verify(k, &bytes, &signature)) {
        return Err(Rejection::SignatureInvalid);
    }
    if manifest.channel != channel.as_str() {
        return Err(Rejection::WrongChannel);
    }
    if manifest.build != build {
        return Err(Rejection::BuildMismatch);
    }
    let record = std::fs::read(dir.join(super::COMPLETION_FILE))
        .ok()
        .and_then(|b| CompletionRecord::parse(&b))
        .filter(|r| r.build == build)
        .ok_or(Rejection::ExtractionIncomplete)?;
    record.check(&dir.join(super::SITE_DIR))?;
    Ok(Inspection { build, min_native_api: manifest.min_native_api, version: manifest.version })
}

#[cfg(test)]
#[path = "startup.test.rs"]
mod tests;
