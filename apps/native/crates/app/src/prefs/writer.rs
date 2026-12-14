//! Device files written off the UI thread (step 5a of the native perf plan). A change on the UI
//! thread hands its bytes here and returns; one writer thread writes each file at most once per
//! 300 ms (the newest bytes win), atomically, creating its folder once.
//!
//! The traps this file exists for:
//!   - **A load reads what waits to be written**, so a read right after a change (two
//!     `TasksFiles::remember` in a row) never sees the file as it was and writes the older copy back.
//!   - **Nothing waits past a quit or a sign-out**: `flush` writes everything now and waits (the
//!     window's `on_quit` / `on_close`); `flush_soon` writes now without waiting (sign-out).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

/// How long a change waits for the next one before its file is written.
pub const DEBOUNCE: Duration = Duration::from_millis(300);
/// The longest a quit waits for the writer.
const FLUSH_WAIT: Duration = Duration::from_secs(2);
/// The longest a durable save (`write_now`) waits.
const SAVE_WAIT: Duration = Duration::from_secs(10);

type Bytes = Arc<[u8]>;

#[derive(Default)]
struct State {
    /// What waits to be written, by file, with its sequence number.
    pending: HashMap<PathBuf, (u64, Bytes)>,
    /// What the writer is writing now (a load still reads it).
    writing: HashMap<PathBuf, Bytes>,
    /// When the pending files are written.
    due: Option<Instant>,
    /// Write them without waiting for `due`.
    now: bool,
    /// The last change's sequence number, and the newest one whose write has finished.
    seq: u64,
    done: u64,
    /// A file's last failed write, with its sequence number.
    failed: HashMap<PathBuf, (u64, String)>,
}

struct Writer {
    state: Mutex<State>,
    cv: Condvar,
    /// The thread started (else every write happens in the caller).
    threaded: bool,
}

fn writer() -> &'static Writer {
    static W: OnceLock<Writer> = OnceLock::new();
    W.get_or_init(|| {
        // The thread reads `W` only once this returns (`get_or_init` blocks it until then).
        let threaded = std::thread::Builder::new()
            .name("moduo-prefs".into())
            .spawn(run)
            .is_ok();
        Writer {
            state: Mutex::default(),
            cv: Condvar::new(),
            threaded,
        }
    })
}

fn lock(w: &Writer) -> MutexGuard<'_, State> {
    w.state.lock().unwrap_or_else(|e| e.into_inner())
}

/// Writes one file atomically: a temporary file renamed over it.
fn write_file(path: &Path, bytes: &[u8], dirs: &mut HashSet<PathBuf>) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        if !dirs.contains(dir) {
            std::fs::create_dir_all(dir)?;
            dirs.insert(dir.to_path_buf());
        }
    }
    let tmp = path.with_extension("json.tmp");
    if let Err(e) = std::fs::write(&tmp, bytes) {
        // The folder went since (a test's, a wipe): once more from the start.
        let dir = path
            .parent()
            .filter(|_| e.kind() == std::io::ErrorKind::NotFound);
        let Some(dir) = dir else { return Err(e) };
        std::fs::create_dir_all(dir)?;
        std::fs::write(&tmp, bytes)?;
    }
    std::fs::rename(tmp, path)
}

fn run() {
    let w = writer();
    let mut dirs = HashSet::new();
    let mut st = lock(w);
    loop {
        if st.pending.is_empty() {
            st = w.cv.wait(st).unwrap_or_else(|e| e.into_inner());
            continue;
        }
        let wait = st
            .due
            .and_then(|d| d.checked_duration_since(Instant::now()));
        if let (false, Some(wait)) = (st.now, wait.filter(|w| !w.is_zero())) {
            st =
                w.cv.wait_timeout(st, wait)
                    .unwrap_or_else(|e| e.into_inner())
                    .0;
            continue;
        }
        let batch = std::mem::take(&mut st.pending);
        (st.now, st.due) = (false, None);
        let upto = batch.values().map(|(seq, _)| *seq).max().unwrap_or(0);
        st.writing = batch
            .iter()
            .map(|(p, (_, b))| (p.clone(), b.clone()))
            .collect();
        drop(st);
        let mut failed = Vec::new();
        for (path, (seq, bytes)) in &batch {
            if let Err(e) = write_file(path, bytes, &mut dirs) {
                tracing::warn!("{} not saved: {e}", path.display());
                failed.push((path.clone(), (*seq, e.to_string())));
            }
        }
        st = lock(w);
        st.writing.clear();
        st.failed.extend(failed);
        st.done = st.done.max(upto);
        w.cv.notify_all();
    }
}

fn enqueue(path: &Path, bytes: Vec<u8>, now: bool) -> u64 {
    let w = writer();
    let mut st = lock(w);
    st.seq += 1;
    let seq = st.seq;
    st.pending.insert(path.to_path_buf(), (seq, bytes.into()));
    st.due.get_or_insert_with(|| Instant::now() + DEBOUNCE);
    st.now |= now;
    w.cv.notify_all();
    seq
}

/// Waits (at most `limit`) until every change up to `seq` is written.
fn wait_for(seq: u64, limit: Duration) -> MutexGuard<'static, State> {
    let w = writer();
    let until = Instant::now() + limit;
    let mut st = lock(w);
    while st.done < seq {
        let Some(left) = until.checked_duration_since(Instant::now()) else {
            break;
        };
        st =
            w.cv.wait_timeout(st, left)
                .unwrap_or_else(|e| e.into_inner())
                .0;
    }
    st
}

/// Writes `bytes` to `path` within `DEBOUNCE`, off this thread.
pub fn write_later(path: &Path, bytes: Vec<u8>) {
    if !writer().threaded {
        if let Err(e) = write_file(path, &bytes, &mut HashSet::new()) {
            tracing::warn!("{} not saved: {e}", path.display());
        }
        return;
    }
    enqueue(path, bytes, false);
}

/// Writes `bytes` to `path` now and waits for it (a save that must have landed).
pub fn write_now(path: &Path, bytes: Vec<u8>) -> std::io::Result<()> {
    if !writer().threaded {
        return write_file(path, &bytes, &mut HashSet::new());
    }
    let seq = enqueue(path, bytes, true);
    let st = wait_for(seq, SAVE_WAIT);
    if st.done < seq {
        return Err(std::io::Error::other("the preferences writer is stuck"));
    }
    match st.failed.get(path) {
        Some((at, e)) if *at == seq => Err(std::io::Error::other(e.clone())),
        _ => Ok(()),
    }
}

/// The bytes waiting to be written to `path` (or being written), newest first.
pub fn pending(path: &Path) -> Option<Bytes> {
    let st = lock(writer());
    st.pending
        .get(path)
        .map(|(_, b)| b.clone())
        .or_else(|| st.writing.get(path).cloned())
}

/// Writes everything waiting now, without waiting for it (sign-out).
pub fn flush_soon() {
    let w = writer();
    let mut st = lock(w);
    if !st.pending.is_empty() {
        st.now = true;
        w.cv.notify_all();
    }
}

/// Writes everything waiting now and waits for it, a little at most (quit).
pub fn flush() {
    let seq = {
        let w = writer();
        let mut st = lock(w);
        if st.pending.is_empty() && st.writing.is_empty() {
            return;
        }
        st.now = true;
        w.cv.notify_all();
        st.seq
    };
    drop(wait_for(seq, FLUSH_WAIT));
}
