//! What the updater asks of the Mac (ND-6): unpack an update zip, and check an app's code
//! signature and Apple team. Behind [`Platform`] so the tests fake it.

use std::path::{Path, PathBuf};
use std::process::Command;

/// The Mac's side of staging an update. Each call blocks (it runs a process).
pub trait Platform: Send + Sync + 'static {
    /// Unpacks the update zip into `into` (`ditto -x -k`, which keeps the signature).
    fn extract(&self, zip: &Path, into: &Path) -> Result<(), String>;
    /// `codesign --verify --deep --strict` passes.
    fn verify_signature(&self, app: &Path) -> Result<(), String>;
    /// The app's Apple team (`TeamIdentifier`), or `None` when it has none (signed ad hoc,
    /// or not signed).
    fn team_id(&self, app: &Path) -> Option<String>;
}

/// The real Mac: `/usr/bin/ditto` and `/usr/bin/codesign`.
#[derive(Clone, Copy, Debug, Default)]
pub struct MacPlatform;

fn run(cmd: &mut Command) -> Result<String, String> {
    let out = cmd.output().map_err(|e| e.to_string())?;
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if out.status.success() {
        Ok(stderr)
    } else {
        Err(stderr.trim().to_owned())
    }
}

impl Platform for MacPlatform {
    fn extract(&self, zip: &Path, into: &Path) -> Result<(), String> {
        run(Command::new("/usr/bin/ditto")
            .args(["-x", "-k"])
            .arg(zip)
            .arg(into))
        .map(drop)
    }

    fn verify_signature(&self, app: &Path) -> Result<(), String> {
        run(Command::new("/usr/bin/codesign")
            .args(["--verify", "--deep", "--strict"])
            .arg(app))
        .map(drop)
    }

    fn team_id(&self, app: &Path) -> Option<String> {
        // `codesign -dv` prints its description on stderr.
        let text = run(Command::new("/usr/bin/codesign")
            .args(["-dv", "--verbose=2"])
            .arg(app))
        .ok()?;
        parse_team_id(&text)
    }
}

/// The `TeamIdentifier=` line of `codesign -dv`'s output; `None` for "not set" or none.
pub fn parse_team_id(codesign_output: &str) -> Option<String> {
    codesign_output
        .lines()
        .find_map(|l| l.trim().strip_prefix("TeamIdentifier="))
        .map(str::trim)
        .filter(|t| !t.is_empty() && *t != "not set")
        .map(str::to_owned)
}

/// The `.app` bundle the binary at `exe` runs from, or `None` (a `cargo run` binary).
pub fn running_bundle(exe: &Path) -> Option<PathBuf> {
    exe.ancestors()
        .find(|p| p.extension().is_some_and(|e| e == "app"))
        .map(Path::to_path_buf)
}
