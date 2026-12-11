//! One app at a time: a second launch tells the first to come forward and exits (the edge case
//! "two launches at once" in specs/native-foundation.md). The owner holds an exclusive lock on
//! `instance.lock` for its whole life and only then touches the socket, so two launches racing,
//! or racing a crash's leftovers, can't both win. A lock dies with its process.
//!
//! A relaunch is the exception (ND-7): a process started to replace one that is quitting (by the
//! update supervisor, or Rune's relaunch, both through `RUNE_RELAUNCH_AFTER`) waits for that
//! process to let go of the lock instead of handing over to it and exiting.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::net::{SocketAddr, UnixListener, UnixStream};
use std::path::Path;
use std::time::Duration;

const LOCK: &str = "instance.lock";
const SOCKET: &str = "instance.sock";
const ACTIVATE: &str = "activate";
/// The variable naming the process a relaunch waits for (Rune's, `quit/relaunch.rs`).
const RELAUNCH_AFTER: &str = "RUNE_RELAUNCH_AFTER";
/// The longest a relaunch waits for the process it replaces to let go.
const RELAUNCH_WAIT: Duration = Duration::from_secs(15);

/// The running app's hold on being the one instance.
pub struct Owner {
    listener: UnixListener,
    _lock: File,
}

impl Owner {
    pub fn accept(&self) -> io::Result<(UnixStream, SocketAddr)> {
        self.listener.accept()
    }
}

pub enum Claim {
    /// This launch owns the app; listen on it.
    First(Owner),
    /// Another launch owns it and has been told to come forward.
    Second,
}

/// The process this launch replaces (`RUNE_RELAUNCH_AFTER`), if it isn't this one.
pub fn relaunched_after() -> Option<u32> {
    std::env::var(RELAUNCH_AFTER)
        .ok()
        .and_then(|v| v.trim().parse::<u32>().ok())
        .filter(|pid| *pid != std::process::id())
}

/// Claims the app for this launch; a relaunch waits for the process it replaces.
pub fn claim(dir: &Path) -> io::Result<Claim> {
    claim_after(dir, relaunched_after())
}

/// As [`claim`], with `after` the process this launch replaces: while that process still runs
/// and holds the lock, wait (up to [`RELAUNCH_WAIT`]) for it to let go, rather than hand over to
/// it. Once it is gone, a lock still held belongs to another launch, which is brought forward.
pub fn claim_after(dir: &Path, after: Option<u32>) -> io::Result<Claim> {
    std::fs::create_dir_all(dir)?;
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOCK))?;
    let path = dir.join(SOCKET);
    let mut locked = lock.try_lock();
    if let (Err(std::fs::TryLockError::WouldBlock), Some(pid)) = (&locked, after) {
        tracing::info!(pid, "relaunched: waiting for the previous process to quit");
        let until = std::time::Instant::now() + RELAUNCH_WAIT;
        loop {
            std::thread::sleep(Duration::from_millis(25));
            locked = lock.try_lock();
            let waiting = matches!(locked, Err(std::fs::TryLockError::WouldBlock));
            if !waiting || std::time::Instant::now() >= until || !moduo_updater::alive(pid) {
                break;
            }
        }
        if matches!(locked, Err(std::fs::TryLockError::WouldBlock)) {
            // Gone (or hung) now: one last look, then the usual hand-over.
            locked = lock.try_lock();
        }
    }
    match locked {
        Ok(()) => own(lock, &path),
        Err(std::fs::TryLockError::WouldBlock) => {
            // The owner may still be binding its socket: give it a moment.
            for _ in 0..20 {
                if let Ok(mut stream) = UnixStream::connect(&path) {
                    stream.write_all(format!("{ACTIVATE}\n").as_bytes())?;
                    return Ok(Claim::Second);
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Ok(Claim::Second)
        }
        Err(std::fs::TryLockError::Error(err)) => Err(err),
    }
}

/// This launch holds the lock: whatever socket is there was left by a crash.
fn own(lock: File, path: &Path) -> io::Result<Claim> {
    match std::fs::remove_file(path) {
        Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
        _ => {}
    }
    let listener = UnixListener::bind(path)?;
    Ok(Claim::First(Owner {
        listener,
        _lock: lock,
    }))
}

/// Brings the app forward whenever a later launch asks: `activate` runs on a thread of its own
/// (the window's `AppHandle::open`, which shows, restores and fronts it). Keeps listening through a
/// bad message; only `accept` failing ends it.
///
/// Rune's own `rune::single_instance` does the same for a bundled build through Launch Services,
/// but an unbundled one (`cargo run`, the dev loop) claims a socket per app id, not per data
/// folder; this lock is per data folder, so a dev and a release build, or two test folders, never
/// see each other, and a test can prove the hand-over.
pub fn listen(owner: Owner, activate: impl Fn() + Send + 'static) {
    let spawned = std::thread::Builder::new()
        .name("moduo-instance".into())
        .spawn(move || loop {
            let message = owner.accept().map(|(stream, _)| {
                // macOS refuses setsockopt on a socket whose peer has already closed (EINVAL),
                // the normal case for a quick launch. A peer that never closes must not hold the
                // next launch back.
                let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
                let mut bytes = Vec::new();
                let _ = stream.take(64).read_to_end(&mut bytes);
                bytes
            });
            match message {
                Ok(bytes) if bytes.trim_ascii() == ACTIVATE.as_bytes() => activate(),
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!("single-instance socket closed: {err}");
                    break;
                }
            }
        });
    if let Err(err) = spawned {
        tracing::warn!("no single-instance listener: {err}");
    }
}
