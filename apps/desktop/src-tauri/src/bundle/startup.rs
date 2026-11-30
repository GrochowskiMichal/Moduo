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

use super::state::BundleState;
use super::Channel;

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
    todo!()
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
    todo!()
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
    todo!()
}

#[cfg(test)]
#[path = "startup.test.rs"]
mod tests;
