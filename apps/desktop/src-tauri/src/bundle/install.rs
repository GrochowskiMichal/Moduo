//! Unpacking a verified bundle into the channel directory (SF-5), in the
//! layout `startup::inspect_dir` reads (see `bundle/mod.rs`).

use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Cursor};
use std::path::{Path, PathBuf};

use zip::ZipArchive;

use super::completion::{is_plain_path, BundleFile, CompletionRecord};
use super::manifest::Manifest;
use super::{COMPLETION_FILE, MANIFEST_FILE, SIGNATURE_FILE, SITE_DIR};

/// A unix file-type mode that is a symlink.
const S_IFLNK: u32 = 0o120000;
const S_IFMT: u32 = 0o170000;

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
    let mut archive = ZipArchive::new(Cursor::new(zip)).map_err(|_| InstallError::BadZip)?;
    let plan = plan(&mut archive)?;
    if !plan.iter().any(|e| !e.dir && e.path == "index.html") {
        return Err(InstallError::NoEntrypoint);
    }
    fs::create_dir_all(site).map_err(io_error)?;
    let mut files = Vec::new();
    for entry in &plan {
        let target = site.join(&entry.path);
        if entry.dir {
            fs::create_dir_all(&target).map_err(io_error)?;
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(io_error)?;
        }
        let mut reader = archive
            .by_index(entry.index)
            .map_err(|_| InstallError::BadZip)?;
        let mut out = fs::File::create(&target).map_err(io_error)?;
        let size = io::copy(&mut reader, &mut out).map_err(io_error)?;
        files.push(BundleFile {
            path: entry.path.clone(),
            size,
        });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

/// One archive entry that passed the name checks.
struct Planned {
    index: usize,
    /// The entry's path under `site/`, without a directory's trailing `/`.
    path: String,
    dir: bool,
}

/// Check every entry's name and type before anything is written: a plain
/// relative path (`completion::is_plain_path`) without a `:`, not a symlink,
/// and not a second entry for the same path.
fn plan<R: io::Read + io::Seek>(archive: &mut ZipArchive<R>) -> Result<Vec<Planned>, InstallError> {
    let mut seen = BTreeSet::new();
    let mut plan = Vec::with_capacity(archive.len());
    for index in 0..archive.len() {
        let entry = archive
            .by_index_raw(index)
            .map_err(|_| InstallError::BadZip)?;
        // zip 9 checks the name's encoding; a name it can't read is a bad archive.
        let name = entry.name().map_err(|_| InstallError::BadZip)?.to_string();
        let symlink =
            entry.is_symlink() || entry.unix_mode().is_some_and(|m| m & S_IFMT == S_IFLNK);
        let dir = entry.is_dir();
        let path = if dir {
            name.strip_suffix('/').unwrap_or(&name)
        } else {
            name.as_str()
        };
        if symlink || path.contains(':') || !is_plain_path(path) || !seen.insert(path.to_string()) {
            return Err(InstallError::UnsafeEntry(name));
        }
        plan.push(Planned {
            index,
            path: path.to_string(),
            dir,
        });
    }
    Ok(plan)
}

fn io_error(e: io::Error) -> InstallError {
    InstallError::Io(e.to_string())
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
    let build = manifest.build;
    let partial = channel_dir.join(format!("{build}.partial"));
    let target = channel_dir.join(build.to_string());
    let result = (|| {
        remove_dir_if_present(&partial)?;
        fs::create_dir_all(&partial).map_err(io_error)?;
        let files = extract(zip, &partial.join(SITE_DIR))?;
        fs::write(partial.join(MANIFEST_FILE), manifest_text).map_err(io_error)?;
        fs::write(partial.join(SIGNATURE_FILE), signature).map_err(io_error)?;
        let record = CompletionRecord { build, files };
        fs::write(partial.join(COMPLETION_FILE), record.render()).map_err(io_error)?;
        remove_dir_if_present(&target)?;
        fs::rename(&partial, &target).map_err(io_error)?;
        Ok(target)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&partial);
    }
    result
}

fn remove_dir_if_present(dir: &Path) -> Result<(), InstallError> {
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(io_error(e)),
        _ => Ok(()),
    }
}

#[cfg(test)]
#[path = "install.test.rs"]
mod tests;
