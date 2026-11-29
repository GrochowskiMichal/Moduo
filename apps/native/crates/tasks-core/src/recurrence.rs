//! The recurrence engine (`recurrence-engine.ts`, spec §5d, TV-D8, TV-D12): pure functions over
//! the single-row model. A recurring task is one row that cycles; `scheduled_at` carries the current
//! occurrence and the rule's `nextOccurrence` is the stored pointer for when a completed task comes
//! back. Missed occurrences don't exist: no backfill, only the next occurrence. The server owns the
//! pointer and the roll-over; this is for previews ("Done — next: …").
//!
//! The trap: rules read in floating time (the zone's wall clock written as UTC), exactly like the
//! server's `tasks__rrule_next_in`, so a 9:00 repeat stays at 9:00 across a clock change. UNTIL is
//! already the zone's wall clock (the picker writes the local end day's 23:59:59) and is read as
//! written, never floated again. A wall time a clock change makes ambiguous reads as the later
//! instant, one it skips with the offset from before: as Postgres does. Every function takes the
//! zone last; "UTC" (and an unknown zone) is the plain reading.

use chrono::DateTime as ChronoDateTime;
use jiff::tz::TimeZone;
use jiff::{SignedDuration, Timestamp};
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::iso_string;
use moduo_contracts::vocab::TaskStatus;
use rrule::{RRule, RRuleSet, Tz, Unvalidated};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::change::TaskChange;

/// The most occurrences a search walks before it gives up (a guard, as rrule.js's iterator has).
const WALK_LIMIT: usize = 100_000;

/// A task's repeat (`RecurrenceRule`), kept as the server's JSON: keys this port doesn't know ride
/// along untouched.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurrenceRule {
    /// The RRULE body (no DTSTART line).
    pub rrule: String,
    #[serde(default)]
    pub dtstart: Option<String>,
    #[serde(default)]
    pub next_occurrence: Option<String>,
    /// "after_completion": counted from when it was done (27b); absent: on the schedule.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    /// Where "move just this one" took the current occurrence from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moved_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moved_days: Option<i64>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl RecurrenceRule {
    pub fn new(rrule: &str, dtstart: Option<&str>) -> Self {
        RecurrenceRule {
            rrule: rrule.to_string(),
            dtstart: dtstart.map(Into::into),
            next_occurrence: None,
            mode: None,
            moved_from: None,
            moved_days: None,
            extra: Map::new(),
        }
    }

    /// A stored rule, or None when it isn't one.
    pub fn from_value(value: &Value) -> Option<Self> {
        serde_json::from_value(value.clone()).ok()
    }

    pub fn to_value(&self) -> Value {
        serde_json::to_value(self).unwrap_or(Value::Null)
    }

    /// Counted from completion: only the server knows the next date.
    pub fn is_after_completion(&self) -> bool {
        self.mode.as_deref() == Some("after_completion")
    }
}

fn zone_of(zone: &str) -> Option<TimeZone> {
    if zone == "UTC" {
        return None;
    }
    TimeZone::get(zone).ok()
}

/// An instant's wall clock in `zone`, written as UTC (`toFloating`).
pub fn to_floating(at: Timestamp, zone: &str) -> Timestamp {
    let Some(tz) = zone_of(zone) else {
        return at;
    };
    at.to_zoned_datetime(tz)
        .datetime()
        .to_zoned_datetime(TimeZone::UTC)
        .map_or(at, |z| z.timestamp())
}

/// A floating wall clock read back in `zone` (`fromFloating`): ambiguous and skipped times
/// resolve as Postgres resolves them.
pub fn from_floating(floating: Timestamp, zone: &str) -> Timestamp {
    let Some(tz) = zone_of(zone) else {
        return floating;
    };
    let wall = floating.to_zoned_datetime(TimeZone::UTC).datetime();
    tz.to_ambiguous_timestamp(wall).later().unwrap_or(floating)
}

/// The day (YYYY-MM-DD) an instant falls on in `zone` (`todayStr`).
pub fn today_in(at: Timestamp, zone: &str) -> String {
    let tz = zone_of(zone).unwrap_or(TimeZone::UTC);
    at.to_zoned_datetime(tz).date().to_string()
}

fn to_chrono(at: Timestamp) -> Option<ChronoDateTime<Tz>> {
    let nanos = u32::try_from(at.subsec_nanosecond()).ok()?;
    ChronoDateTime::from_timestamp(at.as_second(), nanos).map(|d| d.with_timezone(&Tz::UTC))
}

fn from_chrono(at: &ChronoDateTime<Tz>) -> Option<Timestamp> {
    let nanos = i32::try_from(at.timestamp_subsec_nanos()).ok()?;
    Timestamp::new(at.timestamp(), nanos).ok()
}

/// `UNTIL` as UTC, with or without its `Z` (`tasks__rrule_next_in` reads it so): rrule would read a
/// bare `UNTIL` in the machine's zone and refuse it beside a UTC start. A bare date ends that day.
fn utc_until(rule: &str) -> String {
    rule.split(';')
        .map(|part| {
            let Some(value) = part.strip_prefix("UNTIL=") else {
                return part.to_string();
            };
            let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
            match value.len() {
                8 if digits(value) => format!("UNTIL={value}T000000Z"),
                15 if value.as_bytes()[8] == b'T' && digits(&value[..8]) && digits(&value[9..]) => {
                    format!("UNTIL={value}Z")
                }
                _ => part.to_string(),
            }
        })
        .collect::<Vec<_>>()
        .join(";")
}

/// The rule in floating time for `zone`. Defensive: invalid input is None.
fn to_rrule(rec: &RecurrenceRule, fallback_dtstart: Option<&str>, zone: &str) -> Option<RRuleSet> {
    let text = utc_until(rec.rrule.trim().trim_start_matches("RRULE:"));
    let rule: RRule<Unvalidated> = text.parse().ok()?;
    let anchor = rec
        .dtstart
        .as_deref()
        .or(fallback_dtstart)
        .and_then(|s| s.parse::<Timestamp>().ok())
        // rrule.js starts a rule without DTSTART now, to the second.
        .unwrap_or_else(|| {
            Timestamp::from_second(Timestamp::now().as_second()).unwrap_or_default()
        });
    rule.build(to_chrono(to_floating(anchor, zone))?).ok()
}

fn walk(set: &RRuleSet) -> impl Iterator<Item = Timestamp> + '_ {
    set.into_iter()
        .take(WALK_LIMIT)
        .filter_map(|d| from_chrono(&d))
}

/// First occurrence strictly after `after`, or None (exhausted or invalid rule).
pub fn occurrence_after(
    rec: &RecurrenceRule,
    after: Timestamp,
    fallback_dtstart: Option<&str>,
    zone: &str,
) -> Option<Timestamp> {
    let set = to_rrule(rec, fallback_dtstart, zone)?;
    let floor = to_floating(after, zone);
    let next = walk(&set).find(|d| *d > floor)?;
    Some(from_floating(next, zone))
}

/// Latest occurrence at or before `now`: the task's current occurrence.
pub fn current_occurrence(
    rec: &RecurrenceRule,
    now: Timestamp,
    fallback_dtstart: Option<&str>,
    zone: &str,
) -> Option<Timestamp> {
    let set = to_rrule(rec, fallback_dtstart, zone)?;
    let ceiling = to_floating(now, zone);
    let prev = walk(&set).take_while(|d| *d <= ceiling).last()?;
    Some(from_floating(prev, zone))
}

/// The occurrences from `from` to `to` (both included), at most `limit`: the Calendar's ghosts
/// (REPLAN 27 f). A repeat counted from completion has none.
pub fn occurrences_between(
    rec: &RecurrenceRule,
    from: Timestamp,
    to: Timestamp,
    fallback_dtstart: Option<&str>,
    zone: &str,
    limit: usize,
) -> Vec<Timestamp> {
    if rec.is_after_completion() || to < from {
        return Vec::new();
    }
    let Some(set) = to_rrule(rec, fallback_dtstart, zone) else {
        return Vec::new();
    };
    let (lo, hi) = (to_floating(from, zone), to_floating(to, zone));
    walk(&set)
        .skip_while(|d| *d < lo)
        .take_while(|d| *d <= hi)
        .take(limit)
        .map(|d| from_floating(d, zone))
        .collect()
}

/// "Change the pattern" (REPLAN 27 g): DTSTART moves to `to`; a weekly rule's one weekday and a
/// monthly rule's one day of the month follow it. Other rules keep their parts.
pub fn change_pattern_rule(rec: &RecurrenceRule, to: Timestamp, zone: &str) -> RecurrenceRule {
    const DAYS: [&str; 7] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
    let wall = to_floating(to, zone).to_zoned_datetime(TimeZone::UTC);
    let parts: Vec<&str> = rec
        .rrule
        .split(';')
        .filter(|p| !p.trim().is_empty())
        .collect();
    let freq = parts
        .iter()
        .find(|p| p.to_uppercase().starts_with("FREQ="))
        .map(|p| p[5..].to_uppercase());
    let next: Vec<String> = parts
        .iter()
        .map(|part| {
            let (raw_key, value) = part.split_once('=').unwrap_or((part, ""));
            let key = raw_key.trim().to_uppercase();
            let value = value.trim();
            let two_letters = value.len() == 2 && value.chars().all(|c| c.is_ascii_alphabetic());
            if key == "BYDAY" && freq.as_deref() == Some("WEEKLY") && two_letters {
                let day = DAYS[wall.weekday().to_sunday_zero_offset() as usize];
                return format!("BYDAY={day}");
            }
            let day_number =
                (1..=2).contains(&value.len()) && value.chars().all(|c| c.is_ascii_digit());
            if key == "BYMONTHDAY" && freq.as_deref() == Some("MONTHLY") && day_number {
                return format!("BYMONTHDAY={}", wall.day());
            }
            part.to_string()
        })
        .collect();
    RecurrenceRule {
        rrule: next.join(";"),
        dtstart: Some(iso_string(to)),
        next_occurrence: None,
        moved_from: None,
        moved_days: None,
        ..rec.clone()
    }
}

/// The pattern's slot a repeat stands on now (close to the server's `tasks__pattern_slot`):
/// where "move just this one" took it from, else the end of its due day, else its work session.
fn pattern_slot(task: &Task, rec: &RecurrenceRule) -> Option<Timestamp> {
    let due = task.due_on.as_ref().map(|d| format!("{d}T23:59:59.000Z"));
    let candidates = [
        rec.moved_from.as_deref(),
        due.as_deref(),
        task.scheduled_at.as_deref(),
    ];
    for iso in candidates.into_iter().flatten() {
        if let Ok(at) = iso.parse::<Timestamp>() {
            return Some(at);
        }
    }
    None
}

/// The instant a completion advances from: the pending occurrence if it's still ahead (completing
/// early skips it), otherwise now (completing late never backfills).
fn advance_base(task: &Task, rec: &RecurrenceRule, now: Timestamp) -> Timestamp {
    pattern_slot(task, rec)
        .filter(|slot| *slot > now)
        .unwrap_or(now)
}

fn is_open_status(status: TaskStatus) -> bool {
    matches!(status, TaskStatus::Todo | TaskStatus::InProgress)
}

/// Advance-on-done (spec §5d): the pointer a status change gives (`recurrenceOnStatusChange`).
/// On completion it moves to the first occurrence after `max(now, slot)` that isn't on today's
/// date (a repeat done today comes back on a later day, TV-D8); reopening recomputes it after
/// `max(now, slot)`. None when the change isn't a done-transition on a repeating task.
/// TypeScript reads "today" on the device's clock; here it is `zone`'s (the app passes the same).
pub fn recurrence_on_status_change(
    task: &Task,
    next_status: TaskStatus,
    now: Timestamp,
    zone: &str,
) -> Option<RecurrenceRule> {
    let rec = RecurrenceRule::from_value(task.recurrence.as_ref()?)?;
    if next_status == task.status {
        return None;
    }
    let completing = next_status == TaskStatus::Done && task.status != TaskStatus::Done;
    let reopening = task.status == TaskStatus::Done && is_open_status(next_status);
    if !completing && !reopening {
        return None;
    }
    if rec.is_after_completion() {
        return Some(RecurrenceRule {
            next_occurrence: None,
            ..rec
        });
    }
    let created = Some(task.created_at.as_str()).filter(|s| !s.is_empty());
    let mut next = occurrence_after(&rec, advance_base(task, &rec, now), created, zone);
    if completing {
        let today = today_in(now, zone);
        let mut guard = 0;
        while let Some(at) = next {
            if today_in(at, zone) > today || guard >= 400 {
                break;
            }
            next = occurrence_after(&rec, at, created, zone);
            guard += 1;
        }
    }
    Some(RecurrenceRule {
        next_occurrence: next.map(iso_string),
        ..rec
    })
}

/// Skip-occurrence (spec §5d): an open repeating task jumps to the occurrence after
/// `max(now, slot)` without done-credit, releasing today's commit when the new one isn't today.
/// Never touches `reschedule_count`: a skip is a decision, not a slip. None when there's nothing
/// to skip to.
pub fn skip_occurrence_patch(task: &Task, now: Timestamp, zone: &str) -> Option<TaskChange> {
    let rec = RecurrenceRule::from_value(task.recurrence.as_ref()?)?;
    if task.deleted_at.is_some() || !task.category().is_open() {
        return None;
    }
    let created = Some(task.created_at.as_str()).filter(|s| !s.is_empty());
    let next = occurrence_after(&rec, advance_base(task, &rec, now), created, zone)?;
    let after = occurrence_after(&rec, next, created, zone);
    let rule = RecurrenceRule {
        next_occurrence: after.map(iso_string),
        ..rec
    };
    let mut patch = TaskChange {
        scheduled_at: Some(Some(iso_string(next))),
        recurrence: Some(Some(rule.to_value())),
        ..TaskChange::default()
    };
    let today = today_in(now, zone);
    if task.committed_for.as_deref() == Some(today.as_str()) && today_in(next, zone) != today {
        patch.committed_for = Some(None);
        patch.commit_order = Some(None);
    }
    Some(patch)
}

/// One second, for "at or after" searches written as "strictly after a second before".
pub(crate) const ONE_SECOND: SignedDuration = SignedDuration::from_secs(1);
