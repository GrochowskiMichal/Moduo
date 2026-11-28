//! Reading only what changed (`delta.ts`). One delta read for every synced table, and the keyset
//! filter readers page with (docs/gotchas/supabase.md, "A delta read by `updated_at` loses rows
//! unless it pages by key and starts early"):
//!
//!   - **Starts early.** A save stamped T1 can commit after a read at T2, so a read starts
//!     `lag_ms` before its cursor (`stamp_minus`): rows already held come again and land only if
//!     newer.
//!   - **Pages by key.** Offset pages shift when a row of an earlier page is saved mid-read, so
//!     pages continue after the last (stamp, id) read.
//!   - **Moves the cursor only over what was read**, page by page: a read that fails half-way
//!     starts the next one where this one got to.
//!   - **Stops at a page cap** and says so (`capped`): the caller decides what a read that
//!     couldn't reach the end means.

use std::future::Future;

use crate::stamps::{later_of, micros, stamp_minus, timestamp_micros, MissingStamp};

/// One page of a delta.
#[derive(Clone, Debug, PartialEq)]
pub struct DeltaPage<P> {
    pub page: P,
    /// The newest stamp the page read (`None`: none).
    pub newest: Option<String>,
    /// The page stopped at its size: there is more after it.
    pub more: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeltaRead {
    /// Where the next delta starts.
    pub cursor: String,
    /// It stopped at `max_pages` with more to read.
    pub capped: bool,
    /// A page failed (`page` answered `None`); the cursor holds what came before it.
    pub failed: bool,
}

/// Where a delta starts and how far it reads.
#[derive(Clone, Debug)]
pub struct DeltaSpec {
    pub cursor: String,
    pub lag_ms: i64,
    pub max_pages: u32,
    /// How the cursor compares an unreadable stamp.
    pub missing: MissingStamp,
}

/// Read changes since `spec.cursor` (minus the lookback), page by page.
///  - `page(since, prev)`: read one page: the first from `since`, later ones on from `prev`.
///    `None`: the read failed and the delta stops.
///  - `land(page)`: apply it.
///  - `advance(cursor)`: the cursor moved (after each page).
pub async fn read_delta<P, Fut>(
    spec: DeltaSpec,
    mut page: impl FnMut(String, Option<DeltaPage<P>>) -> Fut,
    mut land: impl FnMut(&P),
    mut advance: impl FnMut(&str),
) -> DeltaRead
where
    Fut: Future<Output = Option<DeltaPage<P>>>,
{
    let since = stamp_minus(&spec.cursor, spec.lag_ms);
    let mut cursor = spec.cursor;
    let mut prev: Option<DeltaPage<P>> = None;
    for _ in 0..spec.max_pages {
        let Some(read) = page(since.clone(), prev.take()).await else {
            return DeltaRead {
                cursor,
                capped: false,
                failed: true,
            };
        };
        land(&read.page);
        if let Some(next) = later_of(Some(&cursor), read.newest.as_deref(), spec.missing) {
            cursor = next.to_string();
        }
        advance(&cursor);
        if !read.more {
            return DeltaRead {
                cursor,
                capped: false,
                failed: false,
            };
        }
        prev = Some(read);
    }
    DeltaRead {
        cursor,
        capped: true,
        failed: false,
    }
}

/// The lookback a delta starts from.
pub fn delta_since(cursor: &str, lag_ms: i64) -> String {
    stamp_minus(cursor, lag_ms)
}

/// A value PostgREST reads whole inside `or=(…)` (timestamps carry `:` and `+`).
pub fn pgrst_quoted(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for c in value.chars() {
        if c == '"' || c == '\\' {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('"');
    out
}

/// The keyset filter for the page after (`last_stamp`, `last_key`) in (`stamp`, `key`) order, as
/// PostgREST's `or=(…)`: `stamp > T, or stamp = T and key > id`. Timestamps are double-quoted.
pub fn keyset_after(
    stamp_column: &str,
    key_column: &str,
    last_stamp: &str,
    last_key: &str,
) -> String {
    let at = pgrst_quoted(last_stamp);
    format!("{stamp_column}.gt.{at},and({stamp_column}.eq.{at},{key_column}.gt.{last_key})")
}

/// The newest readable stamp among rows (by `stamp_of`), as the server spelled it: a delta's
/// `max_updated_at`. Rows without a readable stamp don't count.
pub fn newest_stamp<R>(rows: &[R], stamp_of: impl Fn(&R) -> Option<&str>) -> Option<String> {
    let mut newest: Option<&str> = None;
    let mut max = i64::MIN;
    for row in rows {
        let Some(stamp) = stamp_of(row).filter(|s| !s.is_empty()) else {
            continue;
        };
        if let Some(at) = timestamp_micros(Some(stamp)) {
            if at > max {
                max = at;
                newest = Some(stamp);
            }
        }
    }
    newest.map(str::to_string)
}

// ── Two streams, one cursor (TV-D11b) ───────────────────────────────────────
//
// Where the next delta read of a hard-delete table starts. Its changes come in two streams, each
// in stamp order: rows stamped since the cursor, and the tombstones of rows deleted since. A
// stream cut at its ceiling stops at its last stamp; the next read must start there (the earlier
// of the two when both were cut), or whatever lies between that stamp and the other stream's end
// is never read.

/// One stream of a two-stream delta.
#[derive(Clone, Debug, Default)]
pub struct Stream {
    /// The stream's stamps, in the order it was read (ascending).
    pub stamps: Vec<Option<String>>,
    /// The read stopped at its ceiling.
    pub cut: bool,
}

/// An unreadable stamp sorts first: it never wins the cursor.
fn floor(stamp: &str) -> i64 {
    micros(Some(stamp), i64::MIN)
}

fn present(v: &Option<String>) -> Option<&str> {
    v.as_deref().filter(|s| !s.is_empty())
}

/// The cursor after reading both streams (`None` when neither had a stamp).
pub fn delta_cursor(rows: &Stream, graves: &Stream) -> Option<String> {
    let last = |s: &Stream| s.stamps.iter().rev().find_map(present).map(str::to_string);
    let cuts: Vec<String> = [rows, graves]
        .into_iter()
        .filter(|s| s.cut)
        .filter_map(last)
        .collect();
    if let Some(first) = cuts.first() {
        let mut best = first.clone();
        for b in &cuts[1..] {
            if floor(b) < floor(&best) {
                best = b.clone();
            }
        }
        return Some(best);
    }
    let mut newest: Option<&str> = None;
    for v in rows.stamps.iter().chain(&graves.stamps).filter_map(present) {
        if newest.is_none_or(|n| floor(v) > floor(n)) {
            newest = Some(v);
        }
    }
    newest.map(str::to_string)
}
