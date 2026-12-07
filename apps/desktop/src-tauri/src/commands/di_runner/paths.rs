//! Path guards for the runner: the `claude` program it may run, the project
//! folder a session may read, and the temp folder its connector configs live in.

use std::io::Write;
use std::path::{Path, PathBuf};

/// The file name Claude Code's program has (the path the person or PATH names;
/// its symlink target may be a versioned file, as the native installer's is).
#[cfg(not(windows))]
pub(super) const CLAUDE_NAME: &str = "claude";
#[cfg(windows)]
pub(super) const CLAUDE_NAME: &str = "claude.exe";

const BAD_CLAUDE_PATH: &str = "Claude Code's path must be an absolute path to the claude program.";

/// A `claude` program this app may run: the path is absolute and named
/// `claude`, and what it resolves to (canonicalized, symlinks followed) is an
/// existing regular file with an execute bit. Returns the canonical path, which
/// is what runs, so no relative name or PATH lookup ever picks the program.
pub(crate) fn check_claude_binary(path: &Path) -> Result<PathBuf, String> {
    let named = path.file_name().and_then(|n| n.to_str()) == Some(CLAUDE_NAME);
    if !path.is_absolute() || !named {
        return Err(BAD_CLAUDE_PATH.into());
    }
    let real = path.canonicalize().map_err(|_| BAD_CLAUDE_PATH.to_string())?;
    let meta = std::fs::metadata(&real).map_err(|_| BAD_CLAUDE_PATH.to_string())?;
    if !real.is_absolute() || !meta.is_file() {
        return Err(BAD_CLAUDE_PATH.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 {
            return Err(BAD_CLAUDE_PATH.into());
        }
    }
    Ok(real)
}

/// Where `claude` is when no path was set: PATH first, then the usual install
/// folders (an app opened from Finder doesn't get the shell's PATH). Every
/// candidate passes `check_claude_binary`; the result is its canonical path.
pub fn find_claude(path_env: Option<&std::ffi::OsStr>, home: Option<&str>) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = path_env.map(|p| std::env::split_paths(p).collect()).unwrap_or_default();
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    if let Some(h) = home.filter(|h| Path::new(h).is_absolute()) {
        dirs.extend([".local/bin", ".npm-global/bin", ".bun/bin"].map(|d| Path::new(h).join(d)));
    }
    dirs.into_iter().find_map(|d| check_claude_binary(&d.join(CLAUDE_NAME)).ok())
}

/// A path the person set for `claude` (Settings; the webview sends it): None
/// when unset, else it must pass `check_claude_binary`.
pub(crate) fn validate_claude_path(p: Option<&str>) -> Result<Option<PathBuf>, String> {
    match p.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) => check_claude_binary(Path::new(s)).map(Some),
    }
}

/// The program to run: the person's path when set (checked), else the one
/// found on this computer (checked the same way). Never a bare `claude`.
pub(crate) fn resolve_claude(p: Option<&str>) -> Result<PathBuf, String> {
    match validate_claude_path(p)? {
        Some(path) => Ok(path),
        None => find_claude(std::env::var_os("PATH").as_deref(), std::env::var("HOME").ok().as_deref())
            .ok_or_else(|| "Claude Code isn't installed on this computer.".to_string()),
    }
}

/// No character that would break the permission rule a folder goes into.
fn rule_safe(dir: &str) -> bool {
    !dir.is_empty()
        && dir.len() <= 1000
        && !dir.chars().any(|c| c.is_whitespace() || c.is_control() || "(),*?[]{}\"\\'".contains(c))
}

/// A project folder the session may read: absolute, an existing directory
/// once canonicalized (symlinks and `..` resolved), not the whole disk, and
/// with no character that would break the permission rule it goes into.
/// Returns the canonical path. Folders only ever come from the native dialog
/// (`di_runner_pick_folder`) and the store it writes, never the webview.
pub fn validate_folder(dir: &str) -> Result<PathBuf, String> {
    let chars = || "Choose a folder whose path has no spaces, commas, brackets or quotes.".to_string();
    let missing = || "The project folder must be an existing folder (not the whole disk).".to_string();
    if !rule_safe(dir) {
        return Err(chars());
    }
    let p = Path::new(dir);
    if !p.is_absolute() {
        return Err(missing());
    }
    let real = p.canonicalize().map_err(|_| missing())?;
    if !real.is_dir() || real.parent().is_none() {
        return Err(missing());
    }
    if !rule_safe(&real.to_string_lossy()) {
        return Err(chars());
    }
    Ok(real)
}

/// The app's own temp folder for connector configs: `moduo-di-runner` in this
/// user's temp dir, a real folder (never a symlink) only this user can open.
pub(crate) fn runner_temp_dir() -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join("moduo-di-runner");
    let mut b = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(0o700);
    }
    match b.create(&dir) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(format!("Couldn't make the connector config folder: {e}")),
    }
    let meta = std::fs::symlink_metadata(&dir).map_err(|e| e.to_string())?;
    if !meta.file_type().is_dir() {
        return Err("The connector config folder isn't a folder.".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        // SAFETY: geteuid has no preconditions.
        if meta.uid() != unsafe { libc::geteuid() } {
            return Err("The connector config folder belongs to someone else.".into());
        }
        if meta.mode() & 0o077 != 0 {
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
        }
    }
    Ok(dir)
}

/// A fresh connector config path: inside `runner_temp_dir`, with a name made
/// here (a random UUID), so nothing the webview sends names the file.
pub(crate) fn new_config_path() -> Result<PathBuf, String> {
    Ok(runner_temp_dir()?.join(format!("mcp-{}.json", uuid::Uuid::new_v4())))
}

pub(crate) fn write_private(path: &Path, contents: &str) -> std::io::Result<()> {
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    // Path-safe: callers pass only `new_config_path` (app temp folder, a
    // Rust-made name) or the store's sibling in the app data folder.
    // create_new refuses an existing file or symlink.
    let mut f = opts.open(path)?;
    f.write_all(contents.as_bytes())
}
