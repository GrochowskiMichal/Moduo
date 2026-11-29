//! The repeat vocabulary capture reads ("every Monday", "every 2 weeks", "weekdays", "monthly",
//! "every month on the 1st") and the few rules it makes, worked out by hand (the TypeScript used
//! rrule.js): the RRULE body and the next occurrence, in floating time in the person's zone.

use jiff::civil::{Date, DateTime, Weekday};
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};

use super::dates::{add_days, weekday};
use super::text::{at, boundary, is_word, run, skip_ws};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Freq {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct RecurOptions {
    pub freq: Freq,
    pub interval: Option<u32>,
    pub by_weekday: Vec<Weekday>,
    pub by_month_day: Vec<i8>,
}

impl RecurOptions {
    fn new(freq: Freq, interval: Option<u32>) -> Self {
        RecurOptions {
            freq,
            interval,
            by_weekday: Vec::new(),
            by_month_day: Vec::new(),
        }
    }
}

#[derive(Clone, Debug)]
pub(super) struct RecurrenceMatch {
    pub span: (usize, usize),
    /// A second phrase that belongs to the repeat ("on the 1st"), stripped on its own.
    pub extra_span: Option<(usize, usize)>,
    pub options: RecurOptions,
}

/// The first place a phrase sits as whole words.
fn find_phrase(b: &[u8], phrase: &[u8]) -> Option<usize> {
    (0..b.len())
        .find(|&i| b[i..].starts_with(phrase) && boundary(b, i) && boundary(b, i + phrase.len()))
}

/// "every" or "each" at `i` followed by whitespace: where the next word starts.
fn every_at(b: &[u8], i: usize) -> Option<usize> {
    if !boundary(b, i) {
        return None;
    }
    for w in [&b"every"[..], b"each"] {
        if b[i..].starts_with(w) {
            let k = skip_ws(b, i + w.len());
            if k > i + w.len() {
                return Some(k);
            }
        }
    }
    None
}

/// After "other" + whitespace at `k`, where the next word starts.
fn other_at(b: &[u8], k: usize) -> Option<usize> {
    if b[k..].starts_with(b"other") {
        let j = skip_ws(b, k + 5);
        if j > k + 5 {
            return Some(j);
        }
    }
    None
}

/// Detect a repeat phrase from the constrained vocabulary (`b` lower-cased ASCII).
pub(super) fn detect(b: &[u8]) -> Option<RecurrenceMatch> {
    let all = [
        Weekday::Monday,
        Weekday::Tuesday,
        Weekday::Wednesday,
        Weekday::Thursday,
        Weekday::Friday,
    ];
    // "every weekday" / "weekdays" / "each weekday": the leftmost.
    let hit = [&b"every weekday"[..], b"weekdays", b"each weekday"]
        .iter()
        .filter_map(|p| find_phrase(b, p).map(|i| (i, i + p.len())))
        .min();
    if let Some(span) = hit {
        let mut options = RecurOptions::new(Freq::Weekly, None);
        options.by_weekday = all.to_vec();
        return Some(RecurrenceMatch {
            span,
            extra_span: None,
            options,
        });
    }
    // "every monday" / "each fri" / "every other tuesday": the first such words decide.
    for i in 0..b.len() {
        let Some(k) = every_at(b, i) else { continue };
        let word = |s: usize| {
            let e = run(b, s, |c| c.is_ascii_lowercase());
            (e > s && !is_word(at(b, e))).then_some(e)
        };
        let found = other_at(b, k)
            .and_then(|j| word(j).map(|e| (true, j, e)))
            .or_else(|| word(k).map(|e| (false, k, e)));
        let Some((other, s, e)) = found else { continue };
        if let Some(wd) = weekday(&b[s..e]) {
            let mut options = RecurOptions::new(Freq::Weekly, Some(if other { 2 } else { 1 }));
            options.by_weekday = vec![wd];
            return Some(RecurrenceMatch {
                span: (i, e),
                extra_span: None,
                options,
            });
        }
        break;
    }
    // "every 2 weeks" / "every 3 days" / "every other week"
    const UNITS: [(&str, Freq); 8] = [
        ("days", Freq::Daily),
        ("day", Freq::Daily),
        ("weeks", Freq::Weekly),
        ("week", Freq::Weekly),
        ("months", Freq::Monthly),
        ("month", Freq::Monthly),
        ("years", Freq::Yearly),
        ("year", Freq::Yearly),
    ];
    let unit = |s: usize| {
        UNITS.iter().find_map(|&(u, f)| {
            (b[s..].starts_with(u.as_bytes()) && boundary(b, s + u.len()))
                .then_some((s + u.len(), f))
        })
    };
    for i in 0..b.len() {
        let Some(k) = every_at(b, i) else { continue };
        let mut tries: Vec<(usize, u32)> = Vec::new();
        if let Some(j) = other_at(b, k) {
            tries.push((j, 2));
        }
        let de = run(b, k, |c| c.is_ascii_digit());
        let j = skip_ws(b, de);
        if de > k && j > de {
            let n = std::str::from_utf8(&b[k..de])
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(1);
            tries.push((j, n));
        }
        tries.push((k, 1));
        for (s, interval) in tries {
            if let Some((e, freq)) = unit(s) {
                let options = RecurOptions::new(freq, Some(interval));
                return Some(RecurrenceMatch {
                    span: (i, e),
                    extra_span: None,
                    options,
                });
            }
        }
    }
    // single-word cadences
    let hit = [
        ("daily", Freq::Daily),
        ("weekly", Freq::Weekly),
        ("monthly", Freq::Monthly),
        ("yearly", Freq::Yearly),
        ("annually", Freq::Yearly),
    ]
    .iter()
    .filter_map(|&(w, f)| find_phrase(b, w.as_bytes()).map(|i| (i, i + w.len(), f)))
    .min_by_key(|&(i, _, _)| i);
    hit.map(|(s, e, freq)| RecurrenceMatch {
        span: (s, e),
        extra_span: None,
        options: RecurOptions::new(freq, None),
    })
}

/// A monthly repeat can name its day: "every month on the 1st" repeats on the 1st. The ordinal
/// must end the phrase (end of line, punctuation, a time): "on the 3rd floor" is a place.
pub(super) fn with_month_day(b: &[u8], m: Option<RecurrenceMatch>) -> Option<RecurrenceMatch> {
    let mut m = m?;
    if m.options.freq != Freq::Monthly {
        return Some(m);
    }
    for i in 0..b.len() {
        if !boundary(b, i) || !b[i..].starts_with(b"on the ") {
            continue;
        }
        let k = i + 7;
        let de = run(b, k, |c| c.is_ascii_digit());
        if de == k || de - k > 2 {
            continue;
        }
        if ![&b"st"[..], b"nd", b"rd", b"th"]
            .iter()
            .any(|s| b[de..].starts_with(s))
        {
            continue;
        }
        let end = de + 2;
        let r = skip_ws(b, end);
        let ok = r == b.len()
            || b",.;!?".contains(&b[r])
            || b[r].is_ascii_digit()
            || (b[r..].starts_with(b"at") && boundary(b, r + 2));
        if !ok {
            continue;
        }
        let day: i8 = std::str::from_utf8(&b[k..de]).ok()?.parse().ok()?;
        if !(1..=31).contains(&day) {
            return Some(m);
        }
        m.extra_span = Some((i, end));
        m.options.by_month_day = vec![day];
        return Some(m);
    }
    Some(m)
}

fn byday(d: Weekday) -> &'static str {
    ["MO", "TU", "WE", "TH", "FR", "SA", "SU"][d.to_monday_zero_offset() as usize]
}

/// Just the RRULE body, e.g. "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO".
pub(super) fn rrule_body(o: &RecurOptions) -> String {
    let freq = match o.freq {
        Freq::Daily => "DAILY",
        Freq::Weekly => "WEEKLY",
        Freq::Monthly => "MONTHLY",
        Freq::Yearly => "YEARLY",
    };
    let mut parts = vec![format!("FREQ={freq}")];
    if let Some(n) = o.interval {
        parts.push(format!("INTERVAL={n}"));
    }
    if !o.by_weekday.is_empty() {
        let days: Vec<&str> = o.by_weekday.iter().map(|&d| byday(d)).collect();
        parts.push(format!("BYDAY={}", days.join(",")));
    }
    if !o.by_month_day.is_empty() {
        let days: Vec<String> = o.by_month_day.iter().map(|d| d.to_string()).collect();
        parts.push(format!("BYMONTHDAY={}", days.join(",")));
    }
    parts.join(";")
}

/// What the repeat says, for the summary ("every week", "every Monday").
pub(super) fn label(o: &RecurOptions) -> String {
    const NAMES: [&str; 7] = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ];
    let n = o.interval.unwrap_or(1);
    let unit = match o.freq {
        Freq::Daily => "day",
        Freq::Weekly => "week",
        Freq::Monthly => "month",
        Freq::Yearly => "year",
    };
    let mut out = if n > 1 {
        format!("every {n} {unit}s")
    } else {
        format!("every {unit}")
    };
    if o.by_weekday.len() == 5 {
        out = "every weekday".into();
    } else if let [d] = o.by_weekday[..] {
        let name = NAMES[d.to_monday_zero_offset() as usize];
        out = if n > 1 {
            format!("every {n} weeks on {name}")
        } else {
            format!("every {name}")
        };
    }
    if let [d] = o.by_month_day[..] {
        let suffix = match (d % 10, d % 100) {
            (_, 11..=13) => "th",
            (1, _) => "st",
            (2, _) => "nd",
            (3, _) => "rd",
            _ => "th",
        };
        out.push_str(&format!(" on the {d}{suffix}"));
    }
    out
}

fn is_on(o: &RecurOptions, start: Date, d: Date) -> bool {
    let n = i64::from(o.interval.unwrap_or(1).max(1));
    let days = (d - start).get_days() as i64;
    let months = (i64::from(d.year()) - i64::from(start.year())) * 12 + i64::from(d.month())
        - i64::from(start.month());
    match o.freq {
        Freq::Daily => days.rem_euclid(n) == 0,
        Freq::Weekly => {
            let monday = add_days(start, -i64::from(start.weekday().to_monday_zero_offset()));
            let week = ((d - monday).get_days() as i64).div_euclid(7);
            let on_day = if o.by_weekday.is_empty() {
                d.weekday() == start.weekday()
            } else {
                o.by_weekday.contains(&d.weekday())
            };
            on_day && week.rem_euclid(n) == 0
        }
        Freq::Monthly => {
            let on_day = if o.by_month_day.is_empty() {
                d.day() == start.day()
            } else {
                o.by_month_day.contains(&d.day())
            };
            on_day && months.rem_euclid(n) == 0
        }
        Freq::Yearly => {
            d.month() == start.month()
                && d.day() == start.day()
                && (i64::from(d.year()) - i64::from(start.year())).rem_euclid(n) == 0
        }
    }
}

/// The first occurrence at or after `from` (floating: at `dtstart`'s wall clock in `tz`).
pub(super) fn next_occurrence(
    o: &RecurOptions,
    dtstart: DateTime,
    tz: &TimeZone,
    from: Timestamp,
) -> Option<ZonedDateTime> {
    let start = dtstart.date();
    let mut d = start;
    for _ in 0..(366 * 12) {
        if is_on(o, start, d) {
            let at = d
                .to_datetime(dtstart.time())
                .to_zoned_datetime(tz.clone())
                .ok()?;
            if at.timestamp() >= from {
                return Some(at);
            }
        }
        d = add_days(d, 1);
    }
    None
}
