//! Which server row wins (`landing.ts`). Every row a store gets (a read, an op's answer, a
//! Realtime event) goes through one rule (docs/gotchas/supabase.md, "An op's answer can be older
//! than the row the store already holds"):
//!
//!   - **`Answer`** (a read or an op's answer): lands unless the held copy is strictly newer. A
//!     teammate's Realtime row may have landed first.
//!   - **`Live`** (Realtime): lands only if strictly newer. An equal stamp is your own echo and
//!     changes nothing.
//!
//! And a delete leaves marks (gotcha "A delete must leave a mark, or a read already on its way
//! brings the row back"): the deleted row's stamp (an older version never lands, a restore does)
//! and when it went (a read that began earlier skips it). Marks live `gone_ttl_ms`.

use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use indexmap::IndexMap;

use crate::stamps::{is_newer_stamp, MissingStamp};

/// A row as the kernel sees it: an id, maybe a stamp and a soft-delete stamp, and the field
/// patches an overlay or an op's answer lays over it.
pub trait SyncRow: Clone {
    /// A patch of some of the row's fields.
    type Fields: Clone;
    fn id(&self) -> &str;
    fn updated_at(&self) -> Option<&str>;
    fn deleted_at(&self) -> Option<&str>;
    fn apply(&mut self, fields: &Self::Fields);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LandingRule {
    Answer,
    Live,
}

/// Local wall-clock milliseconds (when a read began, when a mark was left).
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

/// Whether a row stamped `incoming` replaces one stamped `held`. A side without a stamp at all
/// (`None`) isn't compared: it lands.
pub fn lands(
    rule: LandingRule,
    incoming: Option<&str>,
    held: Option<&str>,
    missing: MissingStamp,
) -> bool {
    let (Some(incoming), Some(held)) = (incoming, held) else {
        return true;
    };
    match rule {
        LandingRule::Live => is_newer_stamp(Some(incoming), Some(held), missing),
        LandingRule::Answer => !is_newer_stamp(Some(held), Some(incoming), missing),
    }
}

/// A soft-deleted row's server stamp and when it went.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tombstone {
    pub stamp: String,
    pub at: i64,
}

/// One table's held rows with their delete marks. `apply_rows`, `apply_whole` and `forget` are
/// the only ways in and out of `rows`; each says whether anything changed.
pub struct LandedRows<R: SyncRow> {
    /// In the order they first landed.
    pub rows: IndexMap<String, R>,
    /// When each row was last applied (local ms): a whole read that started earlier can't drop
    /// it (it may have been created after the read began).
    pub seen_at: HashMap<String, i64>,
    /// Ids removed (any delete), with when: a read that started earlier can't bring them back.
    pub gone_at: HashMap<String, i64>,
    /// Soft-deleted rows' server stamps: an older version of the row (a late echo, a read in
    /// flight) never brings it back; a restore is newer.
    pub tombstones: HashMap<String, Tombstone>,
    gone_ttl_ms: i64,
    clock: Option<Box<dyn Fn() -> i64>>,
}

impl<R: SyncRow> LandedRows<R> {
    pub fn new(gone_ttl_ms: i64) -> Self {
        Self {
            rows: IndexMap::new(),
            seen_at: HashMap::new(),
            gone_at: HashMap::new(),
            tombstones: HashMap::new(),
            gone_ttl_ms,
            clock: None,
        }
    }

    /// Read the time from `clock` (tests) instead of the wall clock.
    pub fn with_clock(mut self, clock: Box<dyn Fn() -> i64>) -> Self {
        self.clock = Some(clock);
        self
    }

    fn now(&self) -> i64 {
        self.clock.as_ref().map_or_else(now_ms, |c| c())
    }

    /// Rows from a read, an answer or Realtime: each lands by `rule`; a soft-deleted one removes
    /// the held row and leaves its marks. `read_started_at`: they come from a read that began
    /// then; a row removed since (a delete it couldn't know about) stays removed.
    pub fn apply_rows(
        &mut self,
        rows: &[R],
        rule: LandingRule,
        read_started_at: Option<i64>,
    ) -> bool {
        let now = self.now();
        let mut touched = false;
        for row in rows {
            let id = row.id();
            if let Some(started) = read_started_at {
                if self.gone_at.get(id).copied().unwrap_or(-1) >= started {
                    continue;
                }
            }
            if let (Some(tomb), Some(stamp)) = (self.tombstones.get(id), row.updated_at()) {
                if !lands(
                    LandingRule::Live,
                    Some(stamp),
                    Some(&tomb.stamp),
                    MissingStamp::Newer,
                ) {
                    continue;
                }
            }
            if let Some(held) = self.rows.get(id) {
                if !lands(
                    rule,
                    row.updated_at(),
                    held.updated_at(),
                    MissingStamp::Newer,
                ) {
                    continue;
                }
            }
            if row.deleted_at().is_some_and(|d| !d.is_empty()) {
                if self.rows.shift_remove(id).is_some() {
                    touched = true;
                }
                self.seen_at.remove(id);
                self.gone_at.insert(id.to_string(), now);
                if let Some(stamp) = row.updated_at().filter(|s| !s.is_empty()) {
                    self.tombstones.insert(
                        id.to_string(),
                        Tombstone {
                            stamp: stamp.to_string(),
                            at: now,
                        },
                    );
                }
                continue;
            }
            self.rows.insert(id.to_string(), row.clone());
            self.seen_at.insert(id.to_string(), now);
            self.gone_at.remove(id);
            self.tombstones.remove(id);
            touched = true;
        }
        touched
    }

    /// A whole read: what it has lands; what it lacks goes, unless it arrived after the read
    /// began. A read cut at its ceiling (`complete` false) can't tell absent from not-reached, so
    /// it drops nothing.
    pub fn apply_whole(&mut self, rows: &[R], started_at: i64, complete: bool) {
        self.prune();
        let fresh: Vec<R> = rows
            .iter()
            .filter(|r| self.gone_at.get(r.id()).copied().unwrap_or(-1) < started_at)
            .cloned()
            .collect();
        self.apply_rows(&fresh, LandingRule::Answer, Some(started_at));
        if !complete {
            return;
        }
        let present: HashSet<&str> = rows.iter().map(|r| r.id()).collect();
        let dropped: Vec<String> = self
            .rows
            .keys()
            .filter(|id| !present.contains(id.as_str()))
            .filter(|id| self.seen_at.get(*id).copied().unwrap_or(0) < started_at)
            .cloned()
            .collect();
        for id in dropped {
            self.rows.shift_remove(&id);
            self.seen_at.remove(&id);
        }
    }

    /// Remove rows the server says are gone. `read_started_at`: they come from a read that began
    /// then, so a row applied since (restored meanwhile) stays.
    pub fn forget(&mut self, ids: &[impl AsRef<str>], read_started_at: Option<i64>) -> bool {
        if ids.is_empty() {
            return false;
        }
        let now = self.now();
        for id in ids {
            let id = id.as_ref();
            if let Some(started) = read_started_at {
                if self.seen_at.get(id).copied().unwrap_or(0) >= started {
                    continue;
                }
            }
            self.rows.shift_remove(id);
            self.seen_at.remove(id);
            self.gone_at.insert(id.to_string(), now);
        }
        true
    }

    /// The server's answer is the whole of one slice (`in_slice`): held rows of the slice it
    /// lacks go (and stay gone from reads already on their way), its rows land as they are.
    pub fn replace_slice(&mut self, in_slice: impl Fn(&R) -> bool, rows: &[R]) {
        let now = self.now();
        let kept: HashSet<&str> = rows.iter().map(|r| r.id()).collect();
        let slice: Vec<String> = self
            .rows
            .iter()
            .filter(|(_, r)| in_slice(r))
            .map(|(id, _)| id.clone())
            .collect();
        for id in slice {
            self.rows.shift_remove(&id);
            self.seen_at.remove(&id);
            if !kept.contains(id.as_str()) {
                self.gone_at.insert(id, now);
            }
        }
        for row in rows {
            self.rows.insert(row.id().to_string(), row.clone());
            self.seen_at.insert(row.id().to_string(), now);
            self.gone_at.remove(row.id());
        }
    }

    /// Change fields of a held row, keeping its stamp: what an op's answer told without sending
    /// the row. The server's next row for it still replaces it.
    pub fn patch(&mut self, id: &str, fields: &R::Fields) -> bool {
        match self.rows.get_mut(id) {
            Some(row) => {
                row.apply(fields);
                true
            }
            None => false,
        }
    }

    /// Rows read from the device: each lands unless something is held for it already.
    pub fn restore(&mut self, rows: Vec<R>) {
        for row in rows {
            if !self.rows.contains_key(row.id()) {
                self.rows.insert(row.id().to_string(), row);
            }
        }
    }

    /// Drop marks older than `gone_ttl_ms`.
    pub fn prune(&mut self) {
        let cutoff = self.now() - self.gone_ttl_ms;
        self.gone_at.retain(|_, at| *at >= cutoff);
        self.tombstones.retain(|_, t| t.at >= cutoff);
    }
}
