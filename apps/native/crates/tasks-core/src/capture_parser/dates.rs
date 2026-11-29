//! The date phrases capture reads, by hand (the TypeScript used chrono-node): only what the
//! contract cases cover. A day ("today", "tonight", "tomorrow", a weekday, "next Monday",
//! "Dec 15", "October 10 2026", "2026-10-15"), a clock time ("3pm", "3 p.m.", "5:30", "at 5",
//! "at 17", "noon", "3 o'clock", "3PM-4PM"), or a day and a time together. A bare month, a year
//! and "now" are never dates. Also the `/today`-family commands and the `CLOCK_TIME` pattern.

use jiff::civil::{Date, Weekday};

use super::text::{at, boundary, is_word, is_ws, run, skip_ws, word_at};

/// A clock time, with a bare 1–6 o'clock already moved to the afternoon.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Clock {
    pub hour: i8,
    pub minute: i8,
}

/// The first clear date phrase: `[start, end)`, the day it names and its clock time.
#[derive(Clone, Copy, Debug)]
pub(super) struct DateHit {
    pub start: usize,
    pub end: usize,
    pub day: Option<Date>,
    pub clock: Option<Clock>,
}

const WEEKDAYS: [(&str, Weekday); 17] = [
    ("monday", Weekday::Monday),
    ("mon", Weekday::Monday),
    ("tuesday", Weekday::Tuesday),
    ("tue", Weekday::Tuesday),
    ("tues", Weekday::Tuesday),
    ("wednesday", Weekday::Wednesday),
    ("wed", Weekday::Wednesday),
    ("thursday", Weekday::Thursday),
    ("thu", Weekday::Thursday),
    ("thur", Weekday::Thursday),
    ("thurs", Weekday::Thursday),
    ("friday", Weekday::Friday),
    ("fri", Weekday::Friday),
    ("saturday", Weekday::Saturday),
    ("sat", Weekday::Saturday),
    ("sunday", Weekday::Sunday),
    ("sun", Weekday::Sunday),
];

const MONTHS: [&str; 12] = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];

/// A weekday name (lower case), full or short.
pub(super) fn weekday(w: &[u8]) -> Option<Weekday> {
    WEEKDAYS
        .iter()
        .find(|(name, _)| name.as_bytes() == w)
        .map(|&(_, d)| d)
}

fn month(w: &[u8]) -> Option<i8> {
    MONTHS
        .iter()
        .position(|m| {
            let m = m.as_bytes();
            m == w || (w.len() == 3 && &m[..3] == w) || (w == b"sept" && m == b"september")
        })
        .map(|i| i as i8 + 1)
}

/// The English month name, for handing a command's day back to the reader.
pub(super) fn month_name(m: i8) -> &'static str {
    const NAMES: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    NAMES[(m.clamp(1, 12) - 1) as usize]
}

pub(super) fn add_days(d: Date, n: i64) -> Date {
    d.checked_add(jiff::Span::new().days(n)).unwrap_or(d)
}

/// The weekday on or after `today` (forward dates); "next" never means today.
fn weekday_date(today: Date, wd: Weekday, next: bool) -> Date {
    let diff = (i64::from(wd.to_monday_zero_offset())
        - i64::from(today.weekday().to_monday_zero_offset()))
    .rem_euclid(7);
    add_days(today, if next && diff == 0 { 7 } else { diff })
}

fn num(b: &[u8]) -> i32 {
    b.iter().fold(0, |n, &d| n * 10 + i32::from(d - b'0'))
}

/// A day phrase at `i`: its end and the day.
fn try_day(b: &[u8], i: usize, today: Date) -> Option<(usize, Date)> {
    let e = run(b, i, |c| c.is_ascii_lowercase());
    if e == i {
        // 2026-10-15
        let d = |k: usize| at(b, k).is_ascii_digit();
        let iso = (0..4).all(|k| d(i + k))
            && at(b, i + 4) == b'-'
            && d(i + 5)
            && d(i + 6)
            && at(b, i + 7) == b'-'
            && d(i + 8)
            && d(i + 9)
            && !is_word(at(b, i + 10));
        if !iso {
            return None;
        }
        let day = Date::new(
            num(&b[i..i + 4]) as i16,
            num(&b[i + 5..i + 7]) as i8,
            num(&b[i + 8..i + 10]) as i8,
        )
        .ok()?;
        return Some((i + 10, day));
    }
    if is_word(at(b, e)) {
        return None;
    }
    let w = &b[i..e];
    match w {
        b"today" | b"tonight" => return Some((e, today)),
        b"tomorrow" => return Some((e, add_days(today, 1))),
        b"next" | b"this" => {
            let j = skip_ws(b, e);
            let e2 = run(b, j, |c| c.is_ascii_lowercase());
            if j > e && !is_word(at(b, e2)) {
                if let Some(wd) = weekday(&b[j..e2]) {
                    return Some((e2, weekday_date(today, wd, w == b"next")));
                }
            }
            return None;
        }
        _ => {}
    }
    if let Some(wd) = weekday(w) {
        return Some((e, weekday_date(today, wd, false)));
    }
    let m = month(w)?;
    let mut j = e;
    if at(b, j) == b'.' {
        j += 1;
    }
    let k = skip_ws(b, j);
    let de = run(b, k, |c| c.is_ascii_digit());
    if k == j || de == k || de - k > 2 {
        return None;
    }
    let dd = num(&b[k..de]) as i8;
    let mut end = de;
    if [b"st", b"nd", b"rd", b"th"]
        .iter()
        .any(|s| b[end..].starts_with(*s))
    {
        end += 2;
    }
    if is_word(at(b, end)) {
        return None;
    }
    let mut y0 = end;
    if at(b, y0) == b',' {
        y0 += 1;
    }
    let yk = skip_ws(b, y0);
    let ye = run(b, yk, |c| c.is_ascii_digit());
    if yk > end && ye - yk == 4 && !is_word(at(b, ye)) {
        return Some((ye, Date::new(num(&b[yk..ye]) as i16, m, dd).ok()?));
    }
    let this_year = Date::new(today.year(), m, dd).ok()?;
    if this_year < today {
        return Some((end, Date::new(today.year() + 1, m, dd).ok()?));
    }
    Some((end, this_year))
}

/// "am", "pm", "a.m." or "p.m." at `i`: its end and whether it's PM.
fn meridiem(b: &[u8], i: usize) -> Option<(usize, bool)> {
    let pm = match at(b, i) {
        b'a' => false,
        b'p' => true,
        _ => return None,
    };
    if at(b, i + 1) == b'm' && !is_word(at(b, i + 2)) {
        return Some((i + 2, pm));
    }
    if at(b, i + 1) == b'.' && at(b, i + 2) == b'm' {
        let end = if at(b, i + 3) == b'.' { i + 4 } else { i + 3 };
        if !is_word(at(b, end)) {
            return Some((end, pm));
        }
    }
    None
}

/// A clock time at `i` (no "at"); a bare hour only when `bare_ok` (after "at").
fn clock(b: &[u8], i: usize, bare_ok: bool) -> Option<(usize, Clock)> {
    if word_at(b, i, b"noon") {
        return Some((
            i + 4,
            Clock {
                hour: 12,
                minute: 0,
            },
        ));
    }
    if word_at(b, i, b"midnight") {
        return Some((i + 8, Clock { hour: 0, minute: 0 }));
    }
    let de = run(b, i, |c| c.is_ascii_digit());
    let n = de - i;
    if n == 0 || n > 2 {
        return None;
    }
    let h = num(&b[i..de]);
    let mut k = de;
    let mut minute = 0;
    let mut colon = false;
    if at(b, k) == b':'
        && at(b, k + 1).is_ascii_digit()
        && at(b, k + 2).is_ascii_digit()
        && !at(b, k + 3).is_ascii_digit()
    {
        minute = num(&b[k + 1..k + 3]);
        k += 3;
        colon = true;
    }
    // "05:30" is a 24-hour time someone meant; "5" or "5:30" is ambiguous.
    let zero_padded = colon && n == 2 && b[i] == b'0';
    let mut end = k;
    let mer = meridiem(b, skip_ws(b, k));
    let mut oclock = false;
    if let Some((e, _)) = mer {
        end = e;
    } else if is_word(at(b, k)) {
        return None;
    } else {
        let o = skip_ws(b, k);
        for word in ["o'clock", "o\u{2019}clock"] {
            if o > k && b[o..].starts_with(word.as_bytes()) && !is_word(at(b, o + word.len())) {
                end = o + word.len();
                oclock = true;
            }
        }
    }
    if mer.is_none() && !colon && !oclock && !bare_ok {
        return None;
    }
    if minute > 59 || h > 23 || (mer.is_some() && !(1..=12).contains(&h)) {
        return None;
    }
    let mut hour = match mer {
        Some((_, pm)) => h % 12 + if pm { 12 } else { 0 },
        None => h,
    };
    // A bare hour with no AM/PM reads as daytime: 1–6 is the afternoon ("at 5" = 5 PM).
    if mer.is_none() && !zero_padded && (1..=6).contains(&hour) {
        hour += 12;
    }
    // A range ("3PM-4PM") reads as its start and goes whole.
    let r = skip_ws(b, end);
    if at(b, r) == b'-' {
        if let Some((e, _)) = clock(b, skip_ws(b, r + 1), false) {
            end = e;
        }
    }
    Some((
        end,
        Clock {
            hour: hour as i8,
            minute: minute as i8,
        },
    ))
}

/// A time at `i`, with an "at" before it (which makes a bare hour count).
fn try_time(b: &[u8], i: usize) -> Option<(usize, Clock)> {
    if b[i..].starts_with(b"at") {
        let k = skip_ws(b, i + 2);
        if k > i + 2 {
            return clock(b, k, true);
        }
    }
    clock(b, i, false)
}

/// The first clear date phrase in `b` (lower-cased ASCII), forward from `today`.
pub(super) fn find_date(b: &[u8], today: Date) -> Option<DateHit> {
    for i in 0..b.len() {
        if !is_word(b[i]) || (i > 0 && is_word(b[i - 1])) {
            continue;
        }
        // "now" ("right now" too) is a word in a sentence, never a date (MOD-133).
        if word_at(b, i, b"now") {
            continue;
        }
        if let Some((e, day)) = try_day(b, i, today) {
            let mut j = e;
            if at(b, j) == b',' {
                j += 1;
            }
            let k = skip_ws(b, j);
            let timed = if k > e { try_time(b, k) } else { None };
            let (end, clock) = match timed {
                Some((e2, c)) => (e2, Some(c)),
                None => (e, None),
            };
            return Some(DateHit {
                start: i,
                end,
                day: Some(day),
                clock,
            });
        }
        if let Some((e, c)) = try_time(b, i) {
            let k = skip_ws(b, e);
            if k > e {
                let k2 = if word_at(b, k, b"on") {
                    skip_ws(b, k + 2)
                } else {
                    k
                };
                if let Some((e2, day)) = try_day(b, k2, today) {
                    return Some(DateHit {
                        start: i,
                        end: e2,
                        day: Some(day),
                        clock: Some(c),
                    });
                }
            }
            return Some(DateHit {
                start: i,
                end: e,
                day: None,
                clock: Some(c),
            });
        }
    }
    None
}

// ── CLOCK_TIME: the pattern a `/` command's title loses its clock time by ───────

fn core_clock(b: &[u8], q: usize) -> Option<usize> {
    if !boundary(b, q) {
        return None;
    }
    let n = run(b, q, |c| c.is_ascii_digit()) - q;
    // \d{1,2}(?::\d{2})?\s*(?:am|pm)\b
    for dl in [n.min(2), 1].into_iter().filter(|&d| d >= 1 && d <= n) {
        let k = q + dl;
        let mut tails = vec![k];
        if at(b, k) == b':' && at(b, k + 1).is_ascii_digit() && at(b, k + 2).is_ascii_digit() {
            tails.insert(0, k + 3);
        }
        for t in tails {
            let m = skip_ws(b, t);
            if (b[m..].starts_with(b"am") || b[m..].starts_with(b"pm")) && boundary(b, m + 2) {
                return Some(m + 2);
            }
        }
    }
    // \d{1,2}:\d{2}\b
    for dl in [n.min(2), 1].into_iter().filter(|&d| d >= 1 && d <= n) {
        let k = q + dl;
        if at(b, k) == b':'
            && at(b, k + 1).is_ascii_digit()
            && at(b, k + 2).is_ascii_digit()
            && boundary(b, k + 3)
        {
            return Some(k + 3);
        }
    }
    for w in [&b"noon"[..], b"midnight"] {
        if b[q..].starts_with(w) && boundary(b, q + w.len()) {
            return Some(q + w.len());
        }
    }
    None
}

/// The first clock time in `text` ("at 3pm", "15:30", "at 5", "noon"), as `[start, end)`.
pub(super) fn clock_time(text: &str) -> Option<(usize, usize)> {
    let lower = text.to_ascii_lowercase();
    let b = lower.as_bytes();
    for p in 0..=b.len() {
        let after_at = if boundary(b, p) && b[p..].starts_with(b"at") {
            let q = skip_ws(b, p + 2);
            (q > p + 2).then_some(q)
        } else {
            None
        };
        if let Some(q) = after_at {
            if let Some(end) = core_clock(b, q) {
                return Some((p, end));
            }
        }
        if let Some(end) = core_clock(b, p) {
            return Some((p, end));
        }
        if let Some(q) = after_at {
            let de = run(b, q, |c| c.is_ascii_digit());
            if de > q && de - q <= 2 && boundary(b, de) {
                return Some((p, de));
            }
        }
    }
    None
}

// ── the `/today`, `/tomorrow`, `/next week` commands (33a) ──────────────────────

/// Each command in `text`: `[start, end)` and the day it names.
pub(super) fn slash_dates(
    text: &str,
    today: Date,
    week_start: Weekday,
) -> Vec<(usize, usize, Date)> {
    let lower = text.to_ascii_lowercase();
    let b = lower.as_bytes();
    let mut out = Vec::new();
    for i in 0..b.len() {
        if b[i] != b'/' || (i > 0 && !is_ws(b[i - 1])) {
            continue;
        }
        for (word, id) in [("today", 0), ("tomorrow", 1), ("next week", 2)] {
            let end = i + 1 + word.len();
            if !b[i + 1..].starts_with(word.as_bytes()) {
                continue;
            }
            let next = at(b, end);
            if end < b.len() && !is_ws(next) && !b".,;:!?".contains(&next) {
                continue;
            }
            let day = match id {
                0 => today,
                1 => add_days(today, 1),
                _ => {
                    let d = (i64::from(week_start.to_monday_zero_offset())
                        - i64::from(today.weekday().to_monday_zero_offset()))
                    .rem_euclid(7);
                    add_days(today, if d == 0 { 7 } else { d })
                }
            };
            out.push((i, end, day));
        }
    }
    out
}
