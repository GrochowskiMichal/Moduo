//! Unpacking a verified bundle into the channel directory (SF-5), in the
//! layout `startup::inspect_dir` reads (see `bundle/mod.rs`).

use std::path::{Path, PathBuf};

use super::completion::BundleFile;
use super::manifest::Manifest;

/// Why a bundle couldn't be unpacked.
#[derive(Debug, PartialEq, Eq)]
pub enum InstallError {
    /// The zip doesn't read.
    BadZip,
    /// An entry that would land outside `site/`: an absolute path, a `..` or
    /// `.` segment, a backslash, a NUL, a drive letter, or a symlink.
    UnsafeEntry(String),
    /// The zip has no `index.html` at its root.
    NoEntrypoint,
    Io(String),
}

/// Unpack `zip` into `site` (created), refusing any unsafe entry before
/// writing anything. Returns every file written, `/`-separated and sorted,
/// with its size.
pub fn extract(zip: &[u8], site: &Path) -> Result<Vec<BundleFile>, InstallError> {
    todo!()
}

/// Install a verified bundle as `<channel_dir>/<build>/`: unpack into a fresh
/// `<build>.partial/` (removing any earlier partial), write `manifest.json`
/// (the exact signed text), `manifest.sig` and `complete.json` (last, listing
/// what `extract` wrote), then rename it to `<build>/`, replacing an older copy.
/// On any error the partial directory is removed. Returns the build directory.
pub fn install(
    channel_dir: &Path,
    manifest: &Manifest,
    manifest_text: &str,
    signature: &str,
    zip: &[u8],
) -> Result<PathBuf, InstallError> {
    todo!()
}

#[cfg(test)]
#[path = "install.test.rs"]
mod tests;
