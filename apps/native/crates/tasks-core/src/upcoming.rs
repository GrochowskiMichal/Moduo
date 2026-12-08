//! Upcoming (`upcoming.ts`, tasks-v3 §8, call 83; TV-U15), pure: who's in it (your dated tasks plus
//! unassigned ones, minus Backlog and other teams' work; Won't do out; a task done today or later
//! stays in its day), one row per task at its next session or due date, the one Date grouping
//! (Earlier · Today · Tomorrow · five day names · Later, the seven days always shown), the day
//! headers' load line, what a row's date says, and moving a row to another day.
//!
//! The traps this file exists for:
//!   - **The buckets follow the device's day** (`now` carries the zone): at midnight they shift.
//!   - **A missed session and a passed due date are muted words** ("missed 2:00 PM", "late"), never
//!     red, never "overdue".
//!   - **A move's Undo compares moments**, never strings: the server writes "+00:00" for "Z".

use std::sync::Arc;

use jiff::civil::{Date, Time};
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::iso_string;
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory};

use crate::dates::{format_date, format_day};
use crate::grouping::{date_group_of, row_day_of};

/// Upcoming's groups, in order: the Date groups without No date.
pub const UPCOMING_GROUPS: [&str; 9] = [
    "earlier", "today", "tomorrow", "day2", "day3", "day4", "day5", "day6", "later",
];

const ALWAYS_SHOWN: [&str; 7] = ["today", "tomorrow", "day2", "day3", "day4", "day5", "day6"];

/// Who Upcoming covers.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct UpcomingCoverage {
    /// The signed-in person (None: nobody, so only unassigned work).
    pub me: Option<String>,
    /// The teams they're in.
    pub my_teams: Vec<String>,
}

/// One of Upcoming's groups.
#[derive(Clone, Debug, PartialEq)]
pub struct UpcomingGroup {
    pub key: &'static str,
    pub label: String,
    pub tasks: Vec<Arc<Task>>,
}

fn ts(iso: &Option<String>) -> Option<Timestamp> {
    iso.as_deref().filter(|s| !s.is_empty())?.parse().ok()
}

fn tz_of(now: &ZonedDateTime) -> &TimeZone {
    now.time_zone()
}

/// Whether a task shows in Upcoming. A task not saved yet ("" assignee) counts as yours.
pub fn in_upcoming(task: &Task, coverage: &UpcomingCoverage, now: &ZonedDateTime) -> bool {
    if task.deleted_at.is_some() {
        return false;
    }
    let category = task.category();
    if !matches!(
        category,
        TaskStatusCategory::Todo | TaskStatusCategory::InProgress | TaskStatusCategory::Done
    ) {
        return false;
    }
    let Some(day) = row_day_of(task, tz_of(now)) else {
        return false;
    };
    if category == TaskStatusCategory::Done && day < now.date() {
        return false;
    }
    match task.assignee_id.as_deref() {
        Some("") => true,
        Some(a) => coverage.me.as_deref() == Some(a),
        // Unassigned: everyone's to plan, unless routed to a team you're not in.
        None => match task.team_id.clone().flatten() {
            Some(team) => coverage.my_teams.contains(&team),
            None => true,
        },
    }
}

/// The group a task's row date puts it in (never No date for a task in scope).
pub fn upcoming_group_of(task: &Task, now: &ZonedDateTime) -> &'static str {
    match date_group_of(task, now) {
        "none" => "later",
        g => g,
    }
}

/// Whether a task's row stands for a work session (else its due date).
pub fn placed_on_session(task: &Task, tz: &TimeZone) -> bool {
    let Some(s) = ts(&task.scheduled_at) else {
        return false;
    };
    match ts(&task.due_date) {
        None => true,
        Some(d) => s.to_zoned_datetime(tz.clone()).date() <= d.to_zoned_datetime(tz.clone()).date(),
    }
}

/// A session that ended with the task still open: missed.
pub fn is_missed_session(task: &Task, now: &ZonedDateTime) -> bool {
    if !placed_on_session(task, tz_of(now)) || !task.category().is_open() {
        return false;
    }
    let Some(start) = ts(&task.scheduled_at) else {
        return false;
    };
    let mins = task.duration_minutes.unwrap_or(0).max(0);
    start.as_second() + mins * 60 < now.timestamp().as_second()
}

/// The moment a row's date stands for, when it has a time.
fn time_of(task: &Task, tz: &TimeZone) -> Option<Timestamp> {
    if placed_on_session(task, tz) {
        return ts(&task.scheduled_at);
    }
    let (t, d) = (task.due_time.as_deref()?, ts(&task.due_date)?);
    let mut parts = t.split(':').map(|p| p.parse::<i8>().ok());
    let (h, m) = (parts.next().flatten()?, parts.next().flatten()?);
    let day = d.to_zoned_datetime(tz.clone()).date();
    day.to_datetime(Time::new(h, m, 0, 0).ok()?)
        .to_zoned_datetime(tz.clone())
        .ok()
        .map(|z| z.timestamp())
}

fn priority_rank(p: Option<PriorityLevel>) -> usize {
    match p.map(|p| p.as_str()) {
        Some("high") => 0,
        Some("medium") => 1,
        Some("low") => 2,
        _ => 3,
    }
}

/// Upcoming's order: by day; within a day timed rows first (by time), then priority, then the
/// A row with what Upcoming orders it by: its place, its day, its time.
type Keyed<'a> = (usize, Option<Date>, Option<Timestamp>, &'a Arc<Task>);

/// sidebar's project order, then the incoming order. Stable.
pub fn order_upcoming(
    tasks: &[Arc<Task>],
    now: &ZonedDateTime,
    project_rank: impl Fn(&str) -> usize,
) -> Vec<Arc<Task>> {
    let tz = tz_of(now);
    let mut keyed: Vec<Keyed> = tasks
        .iter()
        .enumerate()
        .map(|(i, t)| (i, row_day_of(t, tz), time_of(t, tz), t))
        .collect();
    keyed.sort_by(|a, b| {
        a.1.cmp(&b.1)
            .then_with(|| a.2.is_none().cmp(&b.2.is_none()))
            .then_with(|| a.2.cmp(&b.2))
            .then_with(|| priority_rank(a.3.priority).cmp(&priority_rank(b.3.priority)))
            .then_with(|| project_rank(&a.3.bucket_id).cmp(&project_rank(&b.3.bucket_id)))
            .then_with(|| a.0.cmp(&b.0))
    });
    keyed.into_iter().map(|k| k.3.clone()).collect()
}

/// The group's day (today + n), or None for Earlier and Later.
pub fn upcoming_day(group: &str, now: &ZonedDateTime) -> Option<Date> {
    let n: i64 = match group {
        "today" => 0,
        "tomorrow" => 1,
        g if g.starts_with("day") => g[3..].parse().ok()?,
        _ => return None,
    };
    now.date().checked_add(jiff::Span::new().days(n)).ok()
}

/// A header's name: Earlier · Today · Tomorrow · Thu … · Later.
pub fn upcoming_label(group: &str, now: &ZonedDateTime) -> String {
    match group {
        "earlier" => "Earlier".into(),
        "today" => "Today".into(),
        "tomorrow" => "Tomorrow".into(),
        "later" => "Later".into(),
        g => upcoming_day(g, now)
            .map(|d| d.strftime("%a").to_string())
            .unwrap_or_default(),
    }
}

/// Upcoming's groups, in order: the seven days always, Earlier and Later only with work in them.
pub fn upcoming_groups(tasks: &[Arc<Task>], now: &ZonedDateTime) -> Vec<UpcomingGroup> {
    UPCOMING_GROUPS
        .iter()
        .filter_map(|&key| {
            let list: Vec<Arc<Task>> = tasks
                .iter()
                .filter(|t| upcoming_group_of(t, now) == key)
                .cloned()
                .collect();
            (ALWAYS_SHOWN.contains(&key) || !list.is_empty()).then(|| UpcomingGroup {
                key,
                label: upcoming_label(key, now),
                tasks: list,
            })
        })
        .collect()
}

/// "45m" · "1h" · "2h 30m".
pub fn format_duration(minutes: i64) -> String {
    let (h, m) = (minutes / 60, minutes % 60);
    match (h, m) {
        (0, m) => format!("{m}m"),
        (h, 0) => format!("{h}h"),
        (h, m) => format!("{h}h {m}m"),
    }
}

/// "2:00 PM".
fn format_time(at: Timestamp, tz: &TimeZone) -> String {
    let z = at.to_zoned_datetime(tz.clone());
    let (h, m) = (z.hour(), z.minute());
    let h12 = match h % 12 {
        0 => 12,
        x => x,
    };
    format!("{h12}:{m:02} {}", if h < 12 { "AM" } else { "PM" })
}

fn format_day_time(at: Timestamp, now: &ZonedDateTime) -> String {
    let day = at.to_zoned_datetime(tz_of(now).clone()).date();
    format!(
        "{}, {}",
        format_day(day, now.date()),
        format_time(at, tz_of(now))
    )
}

fn planned_minutes(task: &Task, tz: &TimeZone) -> i64 {
    let m = if placed_on_session(task, tz) {
        task.duration_minutes
    } else {
        crate::estimate_of(task)
    };
    m.filter(|m| *m > 0).unwrap_or(0)
}

/// The quiet line after a header's name: "· Thu, Oct 15 · 3 · ~2h 30m"; None for Earlier and Later.
pub fn upcoming_header_line(
    group: &str,
    tasks: &[Arc<Task>],
    now: &ZonedDateTime,
) -> Option<String> {
    let day = upcoming_day(group, now)?;
    let open: Vec<&Arc<Task>> = tasks.iter().filter(|t| t.category().is_open()).collect();
    let date = if group == "today" || group == "tomorrow" {
        format!("{}, {}", day.strftime("%a"), format_date(day, now.date()))
    } else {
        format_date(day, now.date())
    };
    let mut parts = vec![date];
    if !open.is_empty() {
        parts.push(open.len().to_string());
    }
    let minutes: i64 = open.iter().map(|t| planned_minutes(t, tz_of(now))).sum();
    if minutes > 0 {
        parts.push(format!("~{}", format_duration(minutes)));
    }
    Some(format!("· {}", parts.join(" · ")))
}

/// What a row's date column says in Upcoming.
pub fn upcoming_when(task: &Task, now: &ZonedDateTime) -> Option<String> {
    let tz = tz_of(now);
    let group = upcoming_group_of(task, now);
    let one_day = group != "earlier" && group != "later";
    if placed_on_session(task, tz) {
        let start = ts(&task.scheduled_at)?;
        if is_missed_session(task, now) {
            let same_day = start.to_zoned_datetime(tz.clone()).date() == now.date();
            return Some(if same_day {
                format!("missed {}", format_time(start, tz))
            } else {
                format!("missed {}", format_day_time(start, now))
            });
        }
        if !one_day {
            return Some(format_day_time(start, now));
        }
        let length = task.duration_minutes.unwrap_or(0);
        return Some(if length > 0 {
            format!("{} · {}", format_time(start, tz), format_duration(length))
        } else {
            format_time(start, tz)
        });
    }
    let due = ts(&task.due_date)?;
    let due_day = due.to_zoned_datetime(tz.clone()).date();
    let today = now.date().to_string();
    if crate::is_late(task, &today, tz) {
        return Some(format!("{} · late", format_day(due_day, now.date())));
    }
    if one_day && task.due_time.is_some() {
        if let Some(t) = time_of(task, tz) {
            return Some(format!("due {}", format_time(t, tz)));
        }
    }
    Some(format!("due {}", format_day(due_day, now.date())))
}

// ── moving a row to another day ────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum UpcomingMove {
    /// The due date moves to the day (its midnight, as the app stores it).
    Due { due_date: String, day: String },
    /// The session keeps its clock time on the new day.
    Session { scheduled_at: String, day: String },
}

/// The day a row stands on ("2026-10-13"), or None without a date.
pub fn row_day(task: &Task, tz: &TimeZone) -> Option<String> {
    row_day_of(task, tz).map(|d| d.to_string())
}

/// A day key `days` after another.
pub fn shift_day(day: &str, days: i64) -> String {
    day.parse::<Date>()
        .ok()
        .and_then(|d| d.checked_add(jiff::Span::new().days(days)).ok())
        .map(|d| d.to_string())
        .unwrap_or_else(|| day.to_string())
}

/// The write that puts a row on `day`; None when it's already there or has no date.
pub fn move_to_day(task: &Task, day: &str, tz: &TimeZone) -> Option<UpcomingMove> {
    let current = row_day(task, tz)?;
    if current == day {
        return None;
    }
    let target: Date = day.parse().ok()?;
    if placed_on_session(task, tz) {
        let start = ts(&task.scheduled_at)?.to_zoned_datetime(tz.clone());
        let next = target
            .to_datetime(start.time())
            .to_zoned_datetime(tz.clone())
            .ok()?;
        return Some(UpcomingMove::Session {
            scheduled_at: iso_string(next.timestamp()),
            day: day.to_string(),
        });
    }
    let midnight = target.to_zoned_datetime(tz.clone()).ok()?;
    Some(UpcomingMove::Due {
        due_date: iso_string(midnight.timestamp()),
        day: day.to_string(),
    })
}

/// Where a drop on a group lands.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DropDay {
    Day(String),
    /// Later opens the due picker.
    Pick,
}

/// None for Earlier (a new date is never in the past).
pub fn drop_day_for(group: &str, now: &ZonedDateTime) -> Option<DropDay> {
    match group {
        "later" => Some(DropDay::Pick),
        "earlier" => None,
        g => upcoming_day(g, now).map(|d| DropDay::Day(d.to_string())),
    }
}

/// Whether a dragged row may land in a group (not Earlier, not its own day).
pub fn upcoming_accepts(group: &str, task: &Task, now: &ZonedDateTime) -> bool {
    match drop_day_for(group, now) {
        None => false,
        Some(DropDay::Pick) => upcoming_group_of(task, now) != "later",
        Some(DropDay::Day(d)) => Some(d) != row_day(task, tz_of(now)),
    }
}

/// Whether a row still stands where a move put it (compared as moments).
pub fn still_moved(current: Option<&Task>, mv: &UpcomingMove) -> bool {
    let Some(t) = current else { return false };
    let same =
        |a: &Option<String>, b: &str| ts(a).is_some() && ts(a) == b.parse::<Timestamp>().ok();
    match mv {
        UpcomingMove::Session { scheduled_at, .. } => same(&t.scheduled_at, scheduled_at),
        UpcomingMove::Due { due_date, .. } => same(&t.due_date, due_date),
    }
}
