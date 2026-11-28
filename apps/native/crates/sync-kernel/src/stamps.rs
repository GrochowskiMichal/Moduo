//! Server timestamps as the sync code compares them (`stamps.ts`). Realtime and PostgREST spell
//! timestamptz differently, and two saves can land in the same millisecond, so every comparison
//! goes through microseconds. Carry stamps and keyset positions as text, never a date type: one
//! that drops the microseconds makes a keyset page restarting from it repeat or skip rows.
//!
//! One question every caller answers differently is what a missing (or unreadable) stamp means.
//! The kernel names the two answers in use and each caller picks one:
//!   - `Newer`: anything beats an unknown held stamp, and an unknown incoming stamp beats nothing
//!     known (Tasks: a held row without a stamp is replaced rather than kept).
//!   - `Oldest`: an unknown stamp reads as the epoch (Chat: a missing one never replaces a
//!     stamped row).

use jiff::civil::{Date, Time};
use jiff::tz::{Offset, TimeZone};
use jiff::Timestamp;

/// What a missing or unreadable stamp means to a comparison (see the module doc).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MissingStamp {
    Newer,
    Oldest,
}

fn num(s: &str) -> Option<i32> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse().ok()
}

/// `YYYY-MM-DD[T ]HH:MM:SS[.frac][Z|±HH[[:]MM]]` as microseconds.
fn parse_pg(ts: &str) -> Option<Option<i64>> {
    // Byte slicing below needs ASCII; anything else is not this format.
    if !ts.is_ascii() {
        return None;
    }
    let b = ts.as_bytes();
    if b.len() < 19 || b[4] != b'-' || b[7] != b'-' || !(b[10] == b'T' || b[10] == b' ') {
        return None;
    }
    if b[13] != b':' || b[16] != b':' {
        return None;
    }
    let (y, mo, d) = (num(&ts[0..4])?, num(&ts[5..7])?, num(&ts[8..10])?);
    let (h, mi, s) = (num(&ts[11..13])?, num(&ts[14..16])?, num(&ts[17..19])?);
    let mut rest = &ts[19..];
    let mut frac = "";
    if let Some(r) = rest.strip_prefix('.') {
        let end = r
            .bytes()
            .position(|c| !c.is_ascii_digit())
            .unwrap_or(r.len());
        if end == 0 {
            return None;
        }
        frac = &r[..end];
        rest = &r[end..];
    }
    let offset_secs = match rest {
        "" | "Z" => 0,
        _ => {
            let sign = match rest.as_bytes()[0] {
                b'+' => 1,
                b'-' => -1,
                _ => return None,
            };
            let z = &rest[1..];
            let (hh, mm) = match z.len() {
                2 => (num(z)?, 0),
                4 => (num(&z[..2])?, num(&z[2..])?),
                5 if z.as_bytes()[2] == b':' => (num(&z[..2])?, num(&z[3..])?),
                _ => return None,
            };
            sign * (hh * 3600 + mm * 60)
        }
    };
    let seconds = (|| {
        // Checked constructors: an out-of-range field (25:00, :61, :60) is unreadable, never a panic.
        let time = Time::new(
            h.try_into().ok()?,
            mi.try_into().ok()?,
            s.try_into().ok()?,
            0,
        )
        .ok()?;
        let dt = Date::new(y.try_into().ok()?, mo.try_into().ok()?, d.try_into().ok()?)
            .ok()?
            .to_datetime(time);
        let offset = Offset::from_seconds(offset_secs).ok()?;
        Some(offset.to_timestamp(dt).ok()?.as_second())
    })();
    let Some(seconds) = seconds else {
        return Some(None);
    };
    let digits: String = format!("{frac}000000").chars().take(6).collect();
    let micros: i64 = digits.parse().unwrap_or(0);
    Some(Some(seconds * 1_000_000 + micros))
}

/// A Postgres timestamp as microseconds since the epoch, or `None`. Realtime and PostgREST
/// format timestamptz differently (`2026-10-08 20:05:25.123456+00` vs `…T…+00:00`), and two
/// saves can land in the same millisecond, so this keeps all six fractional digits.
pub fn timestamp_micros(ts: Option<&str>) -> Option<i64> {
    let ts = ts?;
    if ts.is_empty() {
        return None;
    }
    match parse_pg(ts.trim()) {
        Some(parsed) => parsed,
        // Not the Postgres shape: another stamp a parser reads (milliseconds, as `Date.parse`).
        None => ts
            .trim()
            .parse::<Timestamp>()
            .ok()
            .map(|t| t.as_millisecond() * 1000),
    }
}

/// A stamp's microseconds, with `missing` standing in for one that can't be read.
pub fn micros(ts: Option<&str>, missing: i64) -> i64 {
    timestamp_micros(ts).unwrap_or(missing)
}

/// A server stamp moved back by `ms`, keeping its microseconds (a delta's lookback).
pub fn stamp_minus(stamp: &str, ms: i64) -> String {
    let Some(at) = timestamp_micros(Some(stamp)) else {
        return stamp.to_string();
    };
    let Ok(t) = Timestamp::from_microsecond(at - ms * 1000) else {
        return stamp.to_string();
    };
    let dt = TimeZone::UTC.to_datetime(t);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:06}+00:00",
        dt.year(),
        dt.month(),
        dt.day(),
        dt.hour(),
        dt.minute(),
        dt.second(),
        dt.subsec_nanosecond() / 1000
    )
}

/// Whether `incoming` is strictly newer than `held`.
///  - `Newer`: a held stamp that can't be read loses to anything (two unknowns: newer); an
///    unknown incoming stamp never beats a known one.
///  - `Oldest`: an unknown stamp is the epoch: unknown never beats anything, and two unknowns
///    are equal (not newer).
pub fn is_newer_stamp(incoming: Option<&str>, held: Option<&str>, missing: MissingStamp) -> bool {
    if missing == MissingStamp::Oldest {
        return micros(incoming, 0) > micros(held, 0);
    }
    match (timestamp_micros(incoming), timestamp_micros(held)) {
        (Some(a), Some(b)) => a > b,
        (a, b) => a.is_some() || b.is_none(),
    }
}

/// The later of two stamps (either may be absent or empty: the other wins). Between two present
/// stamps, `missing` decides an unreadable one: `Newer` takes `b` when it is newer by
/// `is_newer_stamp`; `Oldest` takes `b` only when it is strictly later by the clock.
pub fn later_of<'a>(
    a: Option<&'a str>,
    b: Option<&'a str>,
    missing: MissingStamp,
) -> Option<&'a str> {
    let a = a.filter(|s| !s.is_empty());
    let b_present = b.filter(|s| !s.is_empty());
    match (a, b_present) {
        (None, _) => b,
        (Some(a), None) => Some(a),
        (Some(a), Some(b)) => Some(if is_newer_stamp(Some(b), Some(a), missing) {
            b
        } else {
            a
        }),
    }
}

// ── Each caller's pick, by its old name ─────────────────────────────────────

/// Tasks: `incoming` strictly newer than `local` (an unknown `local` loses to anything).
pub fn is_newer(incoming: Option<&str>, local: Option<&str>) -> bool {
    is_newer_stamp(incoming, local, MissingStamp::Newer)
}

/// Tasks: the newer of two cursors.
pub fn newest_of<'a>(a: Option<&'a str>, b: Option<&'a str>) -> Option<&'a str> {
    later_of(a, b, MissingStamp::Newer)
}

/// Chat: the later of two stamps by the server's clock (none loses).
pub fn later_stamp<'a>(a: Option<&'a str>, b: Option<&'a str>) -> Option<&'a str> {
    later_of(a, b, MissingStamp::Oldest)
}

/// Chat: whether a row stamped `incoming` is a newer version than the held one (none held: yes).
pub fn is_newer_row(incoming: &str, held: Option<&str>) -> bool {
    match held {
        None => true,
        Some(held) => is_newer_stamp(Some(incoming), Some(held), MissingStamp::Oldest),
    }
}
