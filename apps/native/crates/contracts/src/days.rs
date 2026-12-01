//! The local-day helpers (`task-rows.ts` :67-131). A due day is a calendar day: it never passes
//! through UTC. Each takes the zone; the app passes the device's (`device_zone`).

use jiff::civil::{Date, DateTime};
use jiff::tz::TimeZone;
use jiff::Timestamp;

/// The device's time zone.
pub fn device_zone() -> TimeZone {
    TimeZone::system()
}

/// `YYYY-MM-DD` by shape only (`/^\d{4}-\d{2}-\d{2}$/`).
fn is_day_shaped(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b.iter().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        })
}

/// A real calendar day written YYYY-MM-DD (2026-02-31 is not one).
fn bare_day(s: &str) -> Option<Date> {
    if !is_day_shaped(s) {
        return None;
    }
    let num = |r: std::ops::Range<usize>| s[r].parse::<i16>().ok();
    let (y, m, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    Date::new(y, i8::try_from(m).ok()?, i8::try_from(d).ok()?).ok()
}

/// An instant the way `new Date(iso)` reads one: with an offset it is that instant, without one
/// it is a local time in `tz`.
fn instant_of(iso: &str, tz: &TimeZone) -> Option<Timestamp> {
    if let Ok(ts) = iso.parse::<Timestamp>() {
        return Some(ts);
    }
    let dt = iso.parse::<DateTime>().ok()?;
    dt.to_zoned_datetime(tz.clone()).ok().map(|z| z.timestamp())
}

/// The local calendar day of an instant, YYYY-MM-DD (`localDayOf`). A bare day is already a
/// local day and comes back as it is; a day-shaped string that isn't a real day is unreadable.
pub fn local_day_of(iso: Option<&str>, tz: &TimeZone) -> Option<String> {
    let iso = iso.filter(|s| !s.is_empty())?;
    if bare_day(iso).is_some() {
        return Some(iso.to_string());
    }
    if is_day_shaped(iso) {
        return None;
    }
    let ts = instant_of(iso, tz)?;
    Some(ts.to_zoned_datetime(tz.clone()).date().to_string())
}

/// The local day a task is due (`taskDueDay`): the derived `due_on`, else the due date's local day.
pub fn task_due_day(due_on: Option<&str>, due_date: Option<&str>, tz: &TimeZone) -> Option<String> {
    match due_on {
        Some(day) => Some(day.to_string()),
        None => local_day_of(due_date, tz),
    }
}

/// The `due_on` a patch should carry (`withDueOn`): one that sets the due date also sets the day
/// it stands for here; one that sets `due_on` itself keeps it; otherwise it is left as it was.
pub fn with_due_on(
    due_date: &Option<Option<String>>,
    due_on: Option<Option<String>>,
    tz: &TimeZone,
) -> Option<Option<String>> {
    match (due_date, due_on) {
        (_, Some(kept)) => Some(kept),
        (None, None) => None,
        (Some(date), None) => Some(local_day_of(date.as_deref(), tz)),
    }
}

/// A due day as its local midnight in `tz`, written like `toISOString()` (`dueOnToLocalInstant`).
pub fn due_on_to_local_instant(day: Option<&str>, tz: &TimeZone) -> Option<String> {
    let date = bare_day(day?)?;
    let z = date.to_zoned_datetime(tz.clone()).ok()?;
    Some(iso_string(z.timestamp()))
}

/// An instant as `Date.prototype.toISOString` writes it.
pub fn iso_string(ts: Timestamp) -> String {
    ts.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// A date column's day (`dayOf`): its first ten characters when it starts with a day.
pub fn day_of(value: Option<&str>) -> Option<String> {
    let head = value?.get(..10)?;
    is_day_shaped(head).then(|| head.to_string())
}
