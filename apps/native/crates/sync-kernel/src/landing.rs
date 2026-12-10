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

use crate::journal::Note;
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
    /// Whether `other` is this very row (a landing that changes nothing tells no journal). The
    /// default says no: every landing counts.
    fn same(&self, other: &Self) -> bool {
        let _ = other;
        false
    }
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
        self.land(rows.iter().cloned(), rule, read_started_at, &mut ())
    }

    /// `apply_rows` with the rows moved in (none is copied), telling `note` which ids changed: a
    /// row equal to the one held lands without a note.
    pub fn land(
        &mut self,
        rows: impl IntoIterator<Item = R>,
        rule: LandingRule,
        read_started_at: Option<i64>,
        note: &mut impl Note,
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
            let held = self.rows.get(id);
            if let Some(held) = held {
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
                    note.removed(id);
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
            let changed = held.is_none_or(|held| !held.same(&row));
            let id = id.to_string();
            if changed {
                note.upserted(&id);
            }
            self.seen_at.insert(id.clone(), now);
            self.gone_at.remove(&id);
            self.tombstones.remove(&id);
            self.rows.insert(id, row);
            touched = true;
        }
        touched
    }

    /// A whole read: what it has lands; what it lacks goes, unless it arrived after the read
    /// began. A read cut at its ceiling (`complete` false) can't tell absent from not-reached, so
    /// it drops nothing.
    pub fn apply_whole(&mut self, rows: &[R], started_at: i64, complete: bool) {
        self.land_whole(
            rows.to_vec(),
            &[] as &[String],
            started_at,
            complete,
            &mut (),
        );
    }

    /// `apply_whole` with the rows moved in. `kept`: ids the read also holds that already landed
    /// (a first load's open tasks): they count as read again, without a copy of their rows.
    pub fn land_whole(
        &mut self,
        rows: Vec<R>,
        kept: &[impl AsRef<str>],
        started_at: i64,
        complete: bool,
        note: &mut impl Note,
    ) {
        self.prune();
        // Held rows the read lacks, named before the rows move in (landing them takes out only
        // rows the read has, so it changes nothing here).
        let absent: Vec<String> = if complete {
            let present: HashSet<&str> = rows
                .iter()
                .map(|r| r.id())
                .chain(kept.iter().map(AsRef::as_ref))
                .collect();
            self.rows
                .keys()
                .filter(|id| !present.contains(id.as_str()))
                .cloned()
                .collect()
        } else {
            Vec::new()
        };
        self.read_again(kept, &rows, started_at);
        self.land(rows, LandingRule::Answer, Some(started_at), note);
        if !complete {
            return;
        }
        let dropped: HashSet<String> = absent
            .into_iter()
            .filter(|id| self.seen_at.get(id).copied().unwrap_or(0) < started_at)
            .collect();
        if dropped.is_empty() {
            return;
        }
        for id in &dropped {
            self.seen_at.remove(id);
            note.removed(id);
        }
        self.rows.retain(|id, _| !dropped.contains(id));
    }

    /// Held rows a whole read holds too, without their rows in it: as if each landed again (the
    /// same row: its marks, never a change).
    fn read_again(&mut self, kept: &[impl AsRef<str>], rows: &[R], started_at: i64) {
        if kept.is_empty() {
            return;
        }
        let now = self.now();
        let incoming: HashSet<&str> = rows.iter().map(|r| r.id()).collect();
        for id in kept {
            let id = id.as_ref();
            if incoming.contains(id) || self.gone_at.get(id).copied().unwrap_or(-1) >= started_at {
                continue;
            }
            let Some(held) = self.rows.get(id) else {
                continue;
            };
            if let (Some(tomb), Some(stamp)) = (self.tombstones.get(id), held.updated_at()) {
                if !lands(
                    LandingRule::Live,
                    Some(stamp),
                    Some(&tomb.stamp),
                    MissingStamp::Newer,
                ) {
                    continue;
                }
            }
            self.seen_at.insert(id.to_string(), now);
            self.gone_at.remove(id);
            self.tombstones.remove(id);
        }
    }

    /// Remove rows the server says are gone. `read_started_at`: they come from a read that began
    /// then, so a row applied since (restored meanwhile) stays.
    pub fn forget(&mut self, ids: &[impl AsRef<str>], read_started_at: Option<i64>) -> bool {
        self.forget_noted(ids, read_started_at, &mut ())
    }

    /// `forget`, telling `note` which held rows went.
    pub fn forget_noted(
        &mut self,
        ids: &[impl AsRef<str>],
        read_started_at: Option<i64>,
        note: &mut impl Note,
    ) -> bool {
        if ids.is_empty() {
            return false;
        }
        let now = self.now();
        let mut gone: Vec<&str> = Vec::new();
        for id in ids {
            let id = id.as_ref();
            if let Some(started) = read_started_at {
                if self.seen_at.get(id).copied().unwrap_or(0) >= started {
                    continue;
                }
            }
            if self.rows.contains_key(id) {
                gone.push(id);
                note.removed(id);
            }
            self.seen_at.remove(id);
            self.gone_at.insert(id.to_string(), now);
        }
        self.remove_all(&gone);
        true
    }

    /// Take these held rows out, keeping the order of the rest: one at a time for a few, one pass
    /// for many (each `shift_remove` moves every row after it).
    fn remove_all(&mut self, ids: &[&str]) {
        if ids.len() <= 8 {
            for id in ids {
                self.rows.shift_remove(*id);
            }
            return;
        }
        let gone: HashSet<&str> = ids.iter().copied().collect();
        self.rows.retain(|id, _| !gone.contains(id.as_str()));
    }

    /// The server's answer is the whole of one slice (`in_slice`): held rows of the slice it
    /// lacks go (and stay gone from reads already on their way), its rows land as they are.
    pub fn replace_slice(&mut self, in_slice: impl Fn(&R) -> bool, rows: &[R]) {
        self.replace_slice_noted(in_slice, rows, &mut ());
    }

    /// `replace_slice`, telling `note` what changed.
    pub fn replace_slice_noted(
        &mut self,
        in_slice: impl Fn(&R) -> bool,
        rows: &[R],
        note: &mut impl Note,
    ) {
        let now = self.now();
        let kept: HashSet<&str> = rows.iter().map(|r| r.id()).collect();
        let slice: Vec<String> = self
            .rows
            .iter()
            .filter(|(_, r)| in_slice(r))
            .map(|(id, _)| id.clone())
            .collect();
        {
            let ids: Vec<&str> = slice.iter().map(String::as_str).collect();
            self.remove_all(&ids);
        }
        for id in slice {
            note.removed(&id);
            self.seen_at.remove(&id);
            if !kept.contains(id.as_str()) {
                self.gone_at.insert(id, now);
            }
        }
        for row in rows {
            note.upserted(row.id());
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
        self.restore_noted(rows, &mut ());
    }

    /// `restore`, telling `note` which rows came in.
    pub fn restore_noted(&mut self, rows: Vec<R>, note: &mut impl Note) {
        self.rows.reserve(rows.len());
        for row in rows {
            if !self.rows.contains_key(row.id()) {
                note.upserted(row.id());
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
