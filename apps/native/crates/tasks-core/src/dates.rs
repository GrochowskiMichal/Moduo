//! The few date words the Tasks core says itself (`lib/time-format.ts` `formatDay`, `formatDate`,
//! `formatDuration`), copied from `moduo-ui`'s `dates.rs` because this crate can't depend on GPUI.
//!
//! The trap: an instant is read as a day in the person's zone, never as its UTC day.

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::Timestamp;

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/// "Oct 16", with the year when it is not this year's ("Oct 16, 2027").
pub(crate) fn format_date(d: Date, today: Date) -> String {
    let short = MONTHS[(d.month().clamp(1, 12) - 1) as usize];
    if d.year() == today.year() {
        format!("{short} {}", d.day())
    } else {
        format!("{short} {}, {}", d.day(), d.year())
    }
}

/// "Today", "Tomorrow", "Yesterday", the weekday within the week ahead, else the date.
pub(crate) fn format_day(d: Date, today: Date) -> String {
    match (d - today).get_days() {
        0 => "Today".into(),
        1 => "Tomorrow".into(),
        -1 => "Yesterday".into(),
        2..=6 => DAYS[d.weekday().to_sunday_zero_offset() as usize].into(),
        _ => format_date(d, today),
    }
}

/// An ISO instant's day in `tz`.
pub(crate) fn day_in(iso: &str, tz: &TimeZone) -> Option<Date> {
    let ts: Timestamp = iso.parse().ok()?;
    Some(ts.to_zoned_datetime(tz.clone()).date())
}

/// "45m" · "4h" · "1h 30m", from seconds rounded to the minute (`formatTracked`).
pub(crate) fn format_tracked(seconds: i64) -> String {
    let total = (seconds.max(0) + 30) / 60;
    let (h, m) = (total / 60, total % 60);
    match (h, m) {
        (0, m) => format!("{m}m"),
        (h, 0) => format!("{h}h"),
        (h, m) => format!("{h}h {m}m"),
    }
}
