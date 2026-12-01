//! The Timeline's time axis (`timeline-scale.ts`, TV-TL1, REPLAN 69): zoom levels, day numbers,
//! the endless range, the two-tier header and the "Due per week" buckets. Pure.
//!
//! Days are whole numbers (days since 1970-01-01 of a calendar date), so positions never drift
//! across a DST change. x = (day − range start) × day width; a point sits in the middle of its day.

use std::collections::BTreeMap;

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::Timestamp;

/// A day number: days since 1970-01-01 of a calendar date.
pub type Day = i64;

/// Week · Month · Quarter · Year (REPLAN 69).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TimelineZoom {
    Week,
    Month,
    Quarter,
    Year,
}

pub const TIMELINE_ZOOMS: [TimelineZoom; 4] = [
    TimelineZoom::Week,
    TimelineZoom::Month,
    TimelineZoom::Quarter,
    TimelineZoom::Year,
];

impl TimelineZoom {
    /// The stored word ("week" …).
    pub fn as_str(self) -> &'static str {
        match self {
            TimelineZoom::Week => "week",
            TimelineZoom::Month => "month",
            TimelineZoom::Quarter => "quarter",
            TimelineZoom::Year => "year",
        }
    }

    /// `isTimelineZoom`: a stored word back to a zoom.
    pub fn parse(value: &str) -> Option<Self> {
        TIMELINE_ZOOMS.into_iter().find(|z| z.as_str() == value)
    }

    /// `ZOOM_LABELS`.
    pub fn label(self) -> &'static str {
        match self {
            TimelineZoom::Week => "Week",
            TimelineZoom::Month => "Month",
            TimelineZoom::Quarter => "Quarter",
            TimelineZoom::Year => "Year",
        }
    }

    /// `DAY_WIDTH`: whole pixels per day.
    pub fn day_width(self) -> f64 {
        match self {
            TimelineZoom::Week => 120.0,
            TimelineZoom::Month => 24.0,
            TimelineZoom::Quarter => 10.0,
            TimelineZoom::Year => 3.0,
        }
    }
}

/// One step in (−1) or out (+1), clamped to the ends.
pub fn step_zoom(zoom: TimelineZoom, direction: i32) -> TimelineZoom {
    let i = TIMELINE_ZOOMS.iter().position(|z| *z == zoom).unwrap_or(0) as i32;
    TIMELINE_ZOOMS[(i + direction).clamp(0, 3) as usize]
}

// ── Day numbers ─────────────────────────────────────────────────────────────

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// (year, 0-based month, date) of a day number.
fn parts_of(day: Day) -> (i64, i64, i64) {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    (y, m - 1, d)
}

/// The day number of a calendar date (month is 0-based, as in JS `Date`; it may overflow).
pub fn day_num_of(year: i64, month: i64, day: i64) -> Day {
    let y = year + month.div_euclid(12);
    let m = month.rem_euclid(12);
    days_from_civil(y, m + 1, 1) + day - 1
}

/// The day number of a civil date.
pub fn day_num_of_date(date: Date) -> Day {
    day_num_of(
        i64::from(date.year()),
        i64::from(date.month()) - 1,
        i64::from(date.day()),
    )
}

/// The day number of a date key ("2026-10-13…"), or None when it isn't one.
pub fn day_num_of_key(key: Option<&str>) -> Option<Day> {
    let b = key?.as_bytes();
    if b.len() < 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let num = |r: std::ops::Range<usize>| -> Option<i64> {
        let s = &b[r];
        if !s.iter().all(u8::is_ascii_digit) {
            return None;
        }
        std::str::from_utf8(s).ok()?.parse().ok()
    };
    Some(day_num_of(num(0..4)?, num(5..7)? - 1, num(8..10)?))
}

/// The day number of an ISO instant, read in `tz` (the device's calendar).
pub fn day_num_of_instant(iso: Option<&str>, tz: &TimeZone) -> Option<Day> {
    let ts: Timestamp = iso?.parse().ok()?;
    Some(day_num_of_date(ts.to_zoned_datetime(tz.clone()).date()))
}

/// The civil date of a day number (for the app's date words).
pub fn date_of_day(day: Day) -> Date {
    let (y, m, d) = parts_of(day);
    Date::new(y as i16, (m + 1) as i8, d as i8).unwrap_or_default()
}

/// The date key of a day number ("2026-10-13").
pub fn key_of_day(day: Day) -> String {
    let (y, m, d) = parts_of(day);
    format!("{y:04}-{:02}-{d:02}", m + 1)
}

/// 0 = Sunday … 6 = Saturday (day 0 was a Thursday).
pub fn weekday_of(day: Day) -> i64 {
    (day + 4).rem_euclid(7)
}

/// The first day of the week `day` is in, for a week that starts on `week_starts_on`.
pub fn week_start_of(day: Day, week_starts_on: i64) -> Day {
    day - (weekday_of(day) - week_starts_on).rem_euclid(7)
}

fn next_month_start(day: Day) -> Day {
    let (y, m, _) = parts_of(day);
    day_num_of(y, m + 1, 1)
}

// ── The range ───────────────────────────────────────────────────────────────

/// The days the canvas is drawn for: `start` … `start + days − 1`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TimelineRange {
    pub start: Day,
    pub days: i64,
}

/// A span of days, both ends included (visible days, a draw window).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DayWindow {
    pub from: Day,
    pub to: Day,
}

/// The earliest and latest day anything is drawn on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Extent {
    pub min: Day,
    pub max: Day,
}

const RANGE_PAD_DAYS: i64 = 400;
/// How far one extension reaches when the scroll nears an edge.
pub const RANGE_EXTEND_DAYS: i64 = 365;
const RANGE_CAP_DAYS: i64 = 365 * 5;

/// The first range: today and every dated item (clamped to five years), padded both ways.
pub fn initial_range(today: Day, extent: Option<Extent>) -> TimelineRange {
    let (mut min, mut max) = (today, today);
    if let Some(e) = extent {
        min = (today - RANGE_CAP_DAYS).max(min.min(e.min));
        max = (today + RANGE_CAP_DAYS).min(max.max(e.max));
    }
    let start = min - RANGE_PAD_DAYS;
    TimelineRange {
        start,
        days: max + RANGE_PAD_DAYS - start + 1,
    }
}

/// A grown range, and how many days were added at its start (`shift`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RangeGrowth {
    pub range: TimelineRange,
    pub shift: i64,
}

/// Grow the range when the visible days come within `margin` days of an edge; None: unchanged.
pub fn extend_range(range: TimelineRange, visible: DayWindow, margin: i64) -> Option<RangeGrowth> {
    let TimelineRange {
        mut start,
        mut days,
    } = range;
    let mut shift = 0;
    if visible.from - start < margin {
        start -= RANGE_EXTEND_DAYS;
        days += RANGE_EXTEND_DAYS;
        shift = RANGE_EXTEND_DAYS;
    }
    if start + days - 1 - visible.to < margin {
        days += RANGE_EXTEND_DAYS;
    }
    if start == range.start && days == range.days {
        return None;
    }
    Some(RangeGrowth {
        range: TimelineRange { start, days },
        shift,
    })
}

/// Left edge of a day's column on the track (x of a date).
pub fn x_of_day(range: TimelineRange, day_width: f64, day: Day) -> f64 {
    (day - range.start) as f64 * day_width
}

/// The middle of a day's column.
pub fn day_center_x(range: TimelineRange, day_width: f64, day: Day) -> f64 {
    ((day - range.start) as f64 + 0.5) * day_width
}

/// The day under an x on the track, clamped to the range (date of an x).
pub fn day_at_x(range: TimelineRange, day_width: f64, x: f64) -> Day {
    let idx = (x / day_width).floor();
    let idx = idx.clamp(0.0, (range.days - 1) as f64) as i64;
    range.start + idx
}

/// The days a scroll position shows (whole days, both edges included).
pub fn visible_days(
    range: TimelineRange,
    day_width: f64,
    scroll_left: f64,
    track_width: f64,
) -> DayWindow {
    let left = scroll_left.max(0.0);
    DayWindow {
        from: range.start + (left / day_width).floor() as i64,
        to: range.start + ((left + track_width.max(0.0)) / day_width).ceil() as i64,
    }
}

/// The visible days widened by a screen each side, snapped to blocks of that size.
pub fn draw_window(visible: DayWindow) -> DayWindow {
    let span = 14.max(visible.to - visible.from);
    DayWindow {
        from: (visible.from - span).div_euclid(span) * span,
        to: -((-(visible.to + span)).div_euclid(span)) * span,
    }
}

/// What a zoom holds still: a fractional day and the track x it keeps.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ZoomAnchor {
    pub day: f64,
    pub at: f64,
}

/// The pointer's day for a ⌘-scroll; else Today when on screen, else the middle.
pub fn zoom_anchor(
    range: TimelineRange,
    day_width: f64,
    scroll_left: f64,
    track_width: f64,
    today: Day,
    pointer_x: Option<f64>,
) -> ZoomAnchor {
    if pointer_x.is_none() {
        let today_at = day_center_x(range, day_width, today) - scroll_left;
        if (0.0..=track_width).contains(&today_at) {
            return ZoomAnchor {
                day: today as f64 + 0.5,
                at: today_at,
            };
        }
    }
    let at = pointer_x.map_or(track_width / 2.0, |p| p.clamp(0.0, track_width));
    ZoomAnchor {
        day: range.start as f64 + (scroll_left + at) / day_width,
        at,
    }
}

/// Where the scroll sits with `day` at `fraction` of the way across (0.25 by default).
pub fn scroll_left_for(
    range: TimelineRange,
    day_width: f64,
    day: Day,
    track_width: f64,
    fraction: f64,
) -> f64 {
    (day_center_x(range, day_width, day) - track_width * fraction).max(0.0)
}

// ── The header ──────────────────────────────────────────────────────────────

const MONTHS: [&str; 12] = [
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
const WEEKDAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/// One labelled stretch of a tier: [start, end] in days, inclusive.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HeaderCell {
    pub start: Day,
    pub end: Day,
    pub label: String,
    pub today: bool,
    pub weekend: bool,
}

fn cell(start: Day, end: Day, label: String, today: Day) -> HeaderCell {
    HeaderCell {
        start,
        end,
        label,
        today: today >= start && today <= end,
        weekend: false,
    }
}

/// The top tier: months (with the year when it isn't today's), or years at Year zoom.
pub fn top_tier(zoom: TimelineZoom, window: DayWindow, today: Day) -> Vec<HeaderCell> {
    let mut out = Vec::new();
    let this_year = parts_of(today).0;
    if zoom == TimelineZoom::Year {
        let mut year = parts_of(window.from).0;
        while day_num_of(year, 0, 1) <= window.to {
            let start = day_num_of(year, 0, 1);
            let end = day_num_of(year + 1, 0, 1) - 1;
            out.push(cell(start, end, year.to_string(), today));
            year += 1;
        }
        return out;
    }
    let (y, m, _) = parts_of(window.from);
    let mut start = day_num_of(y, m, 1);
    while start <= window.to {
        let end = next_month_start(start) - 1;
        let (py, pm, _) = parts_of(start);
        let name = MONTHS[pm as usize];
        let label = if py == this_year {
            name.to_string()
        } else {
            format!("{name} {py}")
        };
        out.push(cell(start, end, label, today));
        start = end + 1;
    }
    out
}

/// The bottom tier: days at Week ("Mon 12") and Month ("12"), weeks at Quarter, months at Year.
pub fn bottom_tier(
    zoom: TimelineZoom,
    window: DayWindow,
    today: Day,
    week_starts_on: i64,
) -> Vec<HeaderCell> {
    let mut out = Vec::new();
    match zoom {
        TimelineZoom::Week | TimelineZoom::Month => {
            for day in window.from..=window.to {
                let wd = weekday_of(day);
                let date = parts_of(day).2.to_string();
                let label = if zoom == TimelineZoom::Week {
                    format!("{} {date}", WEEKDAYS[wd as usize])
                } else {
                    date
                };
                out.push(HeaderCell {
                    start: day,
                    end: day,
                    label,
                    today: day == today,
                    weekend: wd == 0 || wd == 6,
                });
            }
        }
        TimelineZoom::Quarter => {
            let mut start = week_start_of(window.from, week_starts_on);
            while start <= window.to {
                out.push(cell(start, start + 6, parts_of(start).2.to_string(), today));
                start += 7;
            }
        }
        TimelineZoom::Year => {
            let (y, m, _) = parts_of(window.from);
            let mut start = day_num_of(y, m, 1);
            while start <= window.to {
                let end = next_month_start(start) - 1;
                let label = MONTHS[parts_of(start).1 as usize][..3].to_string();
                out.push(cell(start, end, label, today));
                start = end + 1;
            }
        }
    }
    out
}

/// The days in `window` where a stronger line marks a month's start (a year's at Year).
pub fn strong_lines(zoom: TimelineZoom, window: DayWindow) -> Vec<Day> {
    if zoom != TimelineZoom::Year {
        return month_lines(window);
    }
    let mut out = Vec::new();
    let mut year = parts_of(window.from).0;
    let mut d = day_num_of(year, 0, 1);
    while d <= window.to {
        if d >= window.from {
            out.push(d);
        }
        year += 1;
        d = day_num_of(year, 0, 1);
    }
    out
}

/// Month starts in `window` (the grid's unit lines at Year zoom).
pub fn month_lines(window: DayWindow) -> Vec<Day> {
    let mut out = Vec::new();
    let (y, m, _) = parts_of(window.from);
    let mut d = day_num_of(y, m, 1);
    while d <= window.to {
        if d >= window.from {
            out.push(d);
        }
        d = next_month_start(d);
    }
    out
}

/// What the grid draws per zoom.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GridUnit {
    Day,
    Week,
    Month,
}

pub fn grid_unit(zoom: TimelineZoom) -> GridUnit {
    match zoom {
        TimelineZoom::Week | TimelineZoom::Month => GridUnit::Day,
        TimelineZoom::Quarter => GridUnit::Week,
        TimelineZoom::Year => GridUnit::Month,
    }
}

/// Due per week (AC2.7): items per week, keyed by the week's first day.
pub fn week_counts(
    days: impl IntoIterator<Item = Day>,
    week_starts_on: i64,
) -> BTreeMap<Day, usize> {
    let mut out = BTreeMap::new();
    for day in days {
        *out.entry(week_start_of(day, week_starts_on)).or_insert(0) += 1;
    }
    out
}
