//! Applying an update needs two things std has only half of (ND-7, specs/native-distribution.md
//! "Apply protocol"): swapping the installed app with the staged one in one atomic step, and
//! the install lock every installer of the app takes first. The lock is `flock` on the sibling
//! `.<App>.app.install.lock`, the same lock Rune's `mac_app_install.py` takes; std's
//! `File::lock` is `flock` on macOS, so it needs no unsafe code here. The swap is
//! `renamex_np(RENAME_SWAP)`, which std doesn't wrap: the one audited call into C.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;

/// Exchanges what `a` and `b` name in one step: at every moment each path holds a whole
/// bundle, so a power cut mid-swap can't leave half an app at either. Both must exist, on the
/// same volume. There is no remove-then-rename fallback.
#[cfg(target_os = "macos")]
pub fn exchange(a: &Path, b: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::raw::{c_char, c_int, c_uint};
    use std::os::unix::ffi::OsStrExt as _;

    extern "C" {
        fn renamex_np(from: *const c_char, to: *const c_char, flags: c_uint) -> c_int;
    }
    /// `<stdio.h>`'s `RENAME_SWAP`.
    const RENAME_SWAP: c_uint = 0x0000_0002;

    let path = |p: &Path| {
        CString::new(p.as_os_str().as_bytes())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "a path with a NUL byte"))
    };
    let (a, b) = (path(a)?, path(b)?);
    #[allow(unsafe_code)]
    // SAFETY: both arguments are NUL-terminated C strings that outlive the call; renamex_np
    // reads them and keeps no pointer; RENAME_SWAP is a defined flag. It only renames.
    let result = unsafe { renamex_np(a.as_ptr(), b.as_ptr(), RENAME_SWAP) };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// Elsewhere there is no atomic exchange we use: refused, never emulated.
#[cfg(not(target_os = "macos"))]
pub fn exchange(_a: &Path, _b: &Path) -> io::Result<()> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "an atomic swap needs macOS",
    ))
}

/// The install lock: an exclusive `flock` on a file that is never deleted (its inode is the
/// lock). Released when dropped, or by the kernel when its process ends, however it ends.
#[derive(Debug)]
pub struct InstallLock {
    _file: File,
}

impl InstallLock {
    fn open(path: &Path) -> io::Result<File> {
        OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(path)
    }

    /// The lock now, or `None` while another process holds it.
    pub fn try_acquire(path: &Path) -> io::Result<Option<InstallLock>> {
        let file = Self::open(path)?;
        match file.try_lock() {
            Ok(()) => Ok(Some(InstallLock { _file: file })),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(err)) => Err(err),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    /// The lock tests take turns: a child spawned by one test briefly holds copies of every open
    /// file (between fork and exec), so another test's lock would read as still held.
    static LOCK_TESTS: Mutex<()> = Mutex::new(());

    #[cfg(target_os = "macos")]
    #[test]
    fn exchange_swaps_two_folders() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        std::fs::create_dir(&a).unwrap();
        std::fs::create_dir(&b).unwrap();
        std::fs::write(a.join("which"), "a").unwrap();
        std::fs::write(b.join("which"), "b").unwrap();
        exchange(&a, &b).unwrap();
        assert_eq!(std::fs::read_to_string(a.join("which")).unwrap(), "b");
        assert_eq!(std::fs::read_to_string(b.join("which")).unwrap(), "a");
        assert!(exchange(&a, &dir.path().join("missing")).is_err());
    }

    #[test]
    fn a_child_process_never_inherits_the_lock() {
        let _turn = LOCK_TESTS.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".App.app.install.lock");
        let held = InstallLock::try_acquire(&path).unwrap().expect("free");
        let mut child = std::process::Command::new("/bin/sleep")
            .arg("1")
            .spawn()
            .unwrap();
        drop(held);
        let again = InstallLock::try_acquire(&path).unwrap();
        let _ = child.kill();
        let _ = child.wait();
        assert!(again.is_some(), "the child kept the lock alive");
    }

    #[test]
    fn the_lock_is_held_once() {
        let _turn = LOCK_TESTS.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".App.app.install.lock");
        let held = InstallLock::try_acquire(&path).unwrap().expect("free");
        assert!(InstallLock::try_acquire(&path).unwrap().is_none());
        drop(held);
        assert!(InstallLock::try_acquire(&path).unwrap().is_some());
        assert!(path.exists(), "the lock file is never deleted");
    }
}
