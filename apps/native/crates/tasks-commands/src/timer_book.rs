//! This device's timer book (NT-56 review): the run whose clock runs here, the runs already settled
//! and the stretches owed to the server. Kept in the data folder (`keep_timer_at`) so a restart or
//! another workspace's commands read the same book; without one it lives in memory.
//!
//! The traps this file exists for:
//!   - **Only a run recorded here as held is saved here.** An ended row naming this device may be
//!     a run this device only ended (the web's), so a restart never infers "ran here" from it.
//!   - **An owed stretch stays until the server answers** (saved, a duplicate or gone): a failed
//!     save is sent again, under the same `fr-<run>` key, so it counts once.
//!   - **Every change reads the file first and writes it whole**: the engine's commands for each
//!     workspace share it on one thread, and one person's book never touches another's.

use std::cell::RefCell;
use std::path::PathBuf;

use moduo_tasks_store::focus_run::{focus_run_row_to_model, focus_run_to_row, FocusRun};
use serde_json::{json, Map, Value};

/// How many settled run ids are kept (a guard for the run just ended; older ones never come back).
const SETTLED_KEPT: usize = 32;
/// A refused save is sent again this many times before it's let go (a lost connection never counts).
pub(crate) const REFUSALS_KEPT: u32 = 5;

/// One stretch the server hasn't taken yet.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Owed {
    pub run_id: String,
    pub workspace_id: String,
    pub task_id: String,
    pub seconds: i64,
    pub ended_at: String,
    pub refusals: u32,
}

impl Owed {
    fn to_value(&self) -> Value {
        json!({
            "run_id": self.run_id, "workspace_id": self.workspace_id, "task_id": self.task_id,
            "seconds": self.seconds, "ended_at": self.ended_at, "refusals": self.refusals,
        })
    }

    fn of(v: &Value) -> Option<Self> {
        let s = |k: &str| v.get(k).and_then(Value::as_str).map(String::from);
        Some(Self {
            run_id: s("run_id")?,
            workspace_id: s("workspace_id")?,
            task_id: s("task_id")?,
            seconds: v.get("seconds")?.as_i64()?,
            ended_at: s("ended_at")?,
            refusals: v.get("refusals").and_then(Value::as_u64).unwrap_or(0) as u32,
        })
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Book {
    /// The run whose clock runs here, as it was when this device took it (its clock fields).
    pub held: Option<FocusRun>,
    pub settled: Vec<String>,
    pub owed: Vec<Owed>,
}

impl Book {
    pub fn settle(&mut self, run_id: &str) {
        if !self.settled.iter().any(|s| s == run_id) {
            self.settled.push(run_id.to_string());
        }
        let extra = self.settled.len().saturating_sub(SETTLED_KEPT);
        self.settled.drain(..extra);
    }

    pub fn is_settled(&self, run_id: &str) -> bool {
        self.settled.iter().any(|s| s == run_id)
    }

    fn to_value(&self) -> Value {
        json!({
            "held": self.held.as_ref().map(focus_run_to_row),
            "settled": self.settled,
            "owed": self.owed.iter().map(Owed::to_value).collect::<Vec<_>>(),
        })
    }

    fn of(v: &Value) -> Self {
        Self {
            held: v.get("held").and_then(focus_run_row_to_model),
            settled: v
                .get("settled")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|s| s.as_str().map(String::from))
                        .collect()
                })
                .unwrap_or_default(),
            owed: v
                .get("owed")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Owed::of).collect())
                .unwrap_or_default(),
        }
    }
}

/// The book of one person on this device.
#[derive(Default)]
pub(crate) struct TimerBook {
    user: String,
    /// `{ "<user id>": <book> }` in the data folder; None: memory only.
    path: RefCell<Option<PathBuf>>,
    mem: RefCell<Book>,
}

impl TimerBook {
    pub fn new(user: &str) -> Self {
        Self {
            user: user.to_string(),
            ..Self::default()
        }
    }

    /// Keep the book in `path` from now on; what memory held so far goes in with it.
    pub fn keep_at(&self, path: PathBuf) {
        let mem = std::mem::take(&mut *self.mem.borrow_mut());
        *self.path.borrow_mut() = Some(path);
        if mem != Book::default() {
            self.update(|b| {
                if b.held.is_none() {
                    b.held = mem.held;
                }
                for id in &mem.settled {
                    b.settle(id);
                }
                for o in mem.owed {
                    if !b.owed.iter().any(|x| x.run_id == o.run_id) {
                        b.owed.push(o);
                    }
                }
            });
        }
    }

    fn file(&self) -> Option<(PathBuf, Map<String, Value>)> {
        let path = self.path.borrow().clone()?;
        let all = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .and_then(|v| match v {
                Value::Object(m) => Some(m),
                _ => None,
            })
            .unwrap_or_default();
        Some((path, all))
    }

    pub fn read(&self) -> Book {
        match self.file() {
            Some((_, all)) => all.get(&self.user).map(Book::of).unwrap_or_default(),
            None => self.mem.borrow().clone(),
        }
    }

    /// Change the book: read, changed, written whole.
    pub fn update<R>(&self, f: impl FnOnce(&mut Book) -> R) -> R {
        let Some((path, mut all)) = self.file() else {
            return f(&mut self.mem.borrow_mut());
        };
        let mut book = all.get(&self.user).map(Book::of).unwrap_or_default();
        let out = f(&mut book);
        all.insert(self.user.clone(), book.to_value());
        let text = Value::Object(all).to_string();
        let tmp = path.with_extension("json.tmp");
        let written = std::fs::write(&tmp, text).and_then(|_| std::fs::rename(&tmp, &path));
        if written.is_err() {
            // The folder can't be written: the book stays right for this run of the app in memory.
            *self.path.borrow_mut() = None;
            *self.mem.borrow_mut() = book;
        }
        out
    }
}
