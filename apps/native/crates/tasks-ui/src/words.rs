//! What the List's cells say (`row-layout.ts`, `time-format.ts`, `row-facts.ts`): one date grammar
//! everywhere (`moduo_ui::dates`) and "late" in words, never a colour
//! (`docs/decisions/tasks.md`, 2026-11-26). A row's instants are read in the clock's zone; a
//! due day stays a calendar day.

use std::collections::HashMap;

use jiff::civil::Date;
use jiff::{Timestamp, ZonedDateTime};
use moduo_contracts::model::{Task, TaskWaitingEntry};
use moduo_contracts::vocab::TaskWaitingKind;
use moduo_tasks_core::{estimate_of, is_drifted, is_late};
use moduo_ui::dates::{format_date, format_day, format_time};

/// Now, and the clock it reads on (the person's region).
#[derive(Clone, Debug, PartialEq)]
pub struct Clock {
    pub now: ZonedDateTime,
    pub hour12: bool,
}

/// The clock to the day: today, the zone and the hour cycle. It changes at midnight, never with a
/// minute.
#[derive(Clone, Debug, PartialEq)]
pub struct DayKey {
    pub today: Date,
    pub zone: jiff::tz::TimeZone,
    pub hour12: bool,
}

/// The clock every view takes: one place, so a frozen clock reaches them all. It reads on the
/// app's time region (`moduo_ui::region`: the saved hour cycle, else the device's).
pub fn clock() -> Clock {
    Clock::system(moduo_ui::region::hour12())
}

impl Clock {
    /// The device's zone, now (or the parity capture's frozen instant, `moduo_ui::clock`).
    pub fn system(hour12: bool) -> Self {
        Self {
            now: moduo_ui::clock::now(),
            hour12,
        }
    }

    pub fn today(&self) -> Date {
        self.now.date()
    }

    /// What a fact that reads only the day sees of the clock (`Ctx::day_clock`).
    pub fn day_key(&self) -> DayKey {
        DayKey {
            today: self.today(),
            zone: self.now.time_zone().clone(),
            hour12: self.hour12,
        }
    }

    fn local(&self, iso: &str) -> Option<ZonedDateTime> {
        iso.parse::<Timestamp>()
            .ok()
            .map(|t| t.to_zoned_datetime(self.now.time_zone().clone()))
    }

    fn time(&self, at: &ZonedDateTime) -> String {
        format_time(at.hour() as u8, at.minute() as u8, self.hour12)
    }
}

/// A file's size (`formatBytes`): "242 KB", "5.3 MB", "2 GB".
pub fn format_bytes(bytes: i64) -> String {
    const MIB: f64 = 1024.0 * 1024.0;
    const GIB: f64 = MIB * 1024.0;
    let b = bytes as f64;
    let trim = |n: f64| {
        if n >= 100.0 {
            format!("{}", n.round())
        } else {
            let r = (n * 10.0).round() / 10.0;
            format!("{r}")
        }
    };
    if bytes <= 0 {
        "0 KB".into()
    } else if b >= GIB {
        format!("{} GB", trim(b / GIB))
    } else if b >= MIB {
        format!("{} MB", trim(b / MIB))
    } else {
        format!("{} KB", (b / 1024.0).round().max(1.0))
    }
}

/// "Today", "Tomorrow", "Thu", "Oct 16", "Jan 5, 2027" (`formatShortDate`); empty when unreadable.
pub fn format_short_date(iso: &str, clock: &Clock) -> String {
    clock
        .local(iso)
        .map(|d| format_day(d.date(), clock.today()))
        .unwrap_or_default()
}

/// A comment's time (`feedTime`): "2:15 PM" today, else "Oct 8" (with the year when it isn't
/// this one).
pub fn format_feed_time(iso: &str, clock: &Clock) -> String {
    clock
        .local(iso)
        .map(|d| {
            if d.date() == clock.today() {
                clock.time(&d)
            } else {
                format_date(d.date(), clock.today())
            }
        })
        .unwrap_or_default()
}

/// "Oct 6, 12:07 PM" (`formatStamp`).
pub fn format_stamp(iso: &str, clock: &Clock) -> String {
    clock
        .local(iso)
        .map(|d| {
            format!(
                "{}, {}",
                format_date(d.date(), clock.today()),
                clock.time(&d)
            )
        })
        .unwrap_or_default()
}

/// "Today, 3:00 PM", "Fri, 9:00 AM", "Oct 7, 9:00 AM" (`formatDayTime`).
pub fn format_day_time(iso: &str, clock: &Clock) -> String {
    clock
        .local(iso)
        .map(|d| {
            format!(
                "{}, {}",
                format_day(d.date(), clock.today()),
                clock.time(&d)
            )
        })
        .unwrap_or_default()
}

/// "3:00 PM" today, else "Fri, 9:00 AM" (`formatWhen`).
pub fn format_when(iso: &str, clock: &Clock) -> String {
    let Some(d) = clock.local(iso) else {
        return String::new();
    };
    if d.date() == clock.today() {
        clock.time(&d)
    } else {
        format!(
            "{}, {}",
            format_day(d.date(), clock.today()),
            clock.time(&d)
        )
    }
}

/// "now", "5m", "3h", "2d", "3w", then the date (`formatAge`).
pub fn format_age(iso: &str, clock: &Clock) -> String {
    let Some(d) = clock.local(iso) else {
        return String::new();
    };
    let secs = clock.now.timestamp().as_second() - d.timestamp().as_second();
    let minutes = secs.div_euclid(60);
    if minutes < 1 {
        return "now".into();
    }
    if minutes < 60 {
        return format!("{minutes}m");
    }
    let hours = minutes / 60;
    if hours < 24 {
        return format!("{hours}h");
    }
    let days = hours / 24;
    if days < 7 {
        return format!("{days}d");
    }
    if days < 35 {
        return format!("{}w", days / 7);
    }
    format_date(d.date(), clock.today())
}

/// "0m", "45m", "4h", "1h 30m".
pub fn format_duration(minutes: i64) -> String {
    let total = minutes.max(0);
    let (h, m) = (total / 60, total % 60);
    match (h, m) {
        (0, m) => format!("{m}m"),
        (h, 0) => format!("{h}h"),
        (h, m) => format!("{h}h {m}m"),
    }
}

/// `MOD-142`; none without a number (not saved yet) or a key.
pub fn handle_label(task_key: Option<&str>, number: Option<i64>) -> Option<String> {
    match (task_key.filter(|k| !k.is_empty()), number) {
        (Some(k), Some(n)) => Some(format!("{k}-{n}")),
        _ => None,
    }
}

/// "Acme rebrand › Design"; the project alone when the task has no section.
pub fn project_label(project: &str, section: Option<&str>) -> String {
    match section {
        Some(s) if !s.is_empty() => format!("{project} › {s}"),
        _ => project.to_string(),
    }
}

/// What a passed due date on an open task adds to its day (REPLAN 23: a word, never a colour).
const LATE_WORDS: &str = " · late";

fn due_words(task: &Task, clock: &Clock) -> Option<String> {
    let due = task.due_date.as_deref()?;
    let day = format_short_date(due, clock);
    if day.is_empty() {
        return None;
    }
    let today = clock.today().to_string();
    Some(if is_late(task, &today, clock.now.time_zone()) {
        format!("{day}{LATE_WORDS}")
    } else {
        day
    })
}

/// Detailed's Due cell: "Today", "Fri", "Oct 16", "Oct 8 · late".
pub fn due_label(task: &Task, clock: &Clock) -> Option<String> {
    due_words(task, clock)
}

/// Detailed's Next session cell.
pub fn session_label(task: &Task, clock: &Clock) -> Option<String> {
    let at = task.scheduled_at.as_deref()?;
    Some(format_when(at, clock)).filter(|s| !s.is_empty())
}

/// Detailed's Updated cell.
pub fn updated_label(task: &Task, clock: &Clock) -> String {
    format_age(&task.updated_at, clock)
}

/// "1h 20m / ~4h", either alone, or none.
pub fn row_time(task: &Task) -> Option<String> {
    let tracked = (task.time_spent_seconds > 0)
        .then(|| format_duration((task.time_spent_seconds as f64 / 60.).round() as i64));
    let estimate = estimate_of(task)
        .filter(|m| *m > 0)
        .map(|m| format!("~{}", format_duration(m)));
    match (tracked, estimate) {
        (Some(t), Some(e)) => Some(format!("{t} / {e}")),
        (t, e) => t.or(e),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum DateKind {
    Scheduled,
    Due,
}

/// The one date a row shows.
#[derive(Clone, Debug, PartialEq, Hash)]
pub struct RowDate {
    pub kind: DateKind,
    /// "10:00 AM", "Thu", "Oct 14", "Oct 8 · late".
    pub label: String,
    /// A passed scheduled time on an open task: quiet emphasis, never red.
    pub drifted: bool,
    /// Both dates in full, the shown one first: the tooltip and the cell's name.
    pub description: String,
}

/// The scheduled time or the due date, whichever comes first by day; the scheduled time wins a
/// tie, and shows as the time when it is today (`rowDate`).
pub fn row_date(task: &Task, clock: &Clock) -> Option<RowDate> {
    // A row that carries only its due day (`due_on`) reads it as that day's local midnight.
    if task.due_date.is_none() && task.due_on.is_some() {
        let mut t = task.to_owned_row();
        t.due_date = moduo_contracts::task_rows::due_on_to_local_instant(
            task.due_on.as_deref(),
            clock.now.time_zone(),
        );
        if t.due_date.is_some() {
            return row_date(&t, clock);
        }
    }
    let scheduled = task.scheduled_at.as_deref().and_then(|s| clock.local(s));
    let due = task.due_date.as_deref().and_then(|s| clock.local(s));
    if scheduled.is_none() && due.is_none() {
        return None;
    }
    let use_due = match (&due, &scheduled) {
        (Some(d), Some(s)) => d.date() < s.date(),
        (Some(_), None) => true,
        _ => false,
    };
    let mut parts = Vec::new();
    if let (Some(_), Some(at)) = (&scheduled, task.scheduled_at.as_deref()) {
        let stamp = format_stamp(at, clock);
        parts.push(format!(
            "Scheduled {}",
            if stamp.is_empty() {
                "—".into()
            } else {
                stamp
            }
        ));
    }
    if let Some(d) = &due {
        let words = format!("Due {}", format_date(d.date(), clock.today()));
        if use_due {
            parts.insert(0, words);
        } else {
            parts.push(words);
        }
    }
    let description = parts.join(" · ");
    if use_due {
        let iso = task.due_date.as_deref().unwrap_or_default();
        return Some(RowDate {
            kind: DateKind::Due,
            label: due_words(task, clock).unwrap_or_else(|| format_short_date(iso, clock)),
            drifted: false,
            description,
        });
    }
    let at = scheduled?;
    Some(RowDate {
        kind: DateKind::Scheduled,
        label: if at.date() == clock.today() {
            clock.time(&at)
        } else {
            format_day(at.date(), clock.today())
        },
        drifted: is_drifted(task, clock.now.timestamp()),
        description,
    })
}

/// Each waiting task's line, "on Anna · 2d": the first thing it waits on by name ("+1" for
/// more), and how long since the earliest (`waitingLabelsOf`).
pub fn waiting_labels_of(
    entries: &[TaskWaitingEntry],
    name_of: impl Fn(&str) -> Option<String>,
    clock: &Clock,
) -> HashMap<String, String> {
    let mut by_task: HashMap<&str, Vec<&TaskWaitingEntry>> = HashMap::new();
    for e in entries {
        by_task.entry(e.task_id.as_str()).or_default().push(e);
    }
    let mut out = HashMap::new();
    for (task_id, mut list) in by_task {
        list.sort_by(|a, b| a.since.cmp(&b.since));
        let Some(first) = list.first() else { continue };
        let who = (first.kind == TaskWaitingKind::Person)
            .then(|| first.reference.as_deref().and_then(&name_of))
            .flatten()
            .or_else(|| first.label.as_ref().map(|l| l.trim().to_string()))
            .unwrap_or_else(|| {
                match first.kind {
                    TaskWaitingKind::Email => "a reply",
                    TaskWaitingKind::Agent => "an agent",
                    _ => "something",
                }
                .into()
            });
        let who = if who.is_empty() {
            "something".into()
        } else {
            who
        };
        let more = if list.len() > 1 {
            format!(" +{}", list.len() - 1)
        } else {
            String::new()
        };
        out.insert(
            task_id.to_string(),
            format!("on {who}{more} · {}", format_age(&first.since, clock)),
        );
    }
    out
}
