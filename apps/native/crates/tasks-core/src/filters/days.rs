//! Calendar-day choices for Filter → Due date, Scheduled and Completed (`day-buckets.ts`). Days are
//! the reader's calendar days; the week starts where Time & region says (TV-D14).

use jiff::civil::Date;
use jiff::ZonedDateTime;
use moduo_contracts::model::Task;

use crate::dates::day_in;
use crate::is_drifted;

/// The Due filter's choices.
pub const DUE_FILTER_VALUES: &[&str] = &["today", "week", "none", "earlier"];
/// The Scheduled filter's choices: "drifted" is a passed time on an open task.
pub const SCHEDULED_FILTER_VALUES: &[&str] = &["today", "week", "none", "drifted"];
/// The Completed filter's choices (TV-U8); "none" = not finished.
pub const COMPLETED_FILTER_VALUES: &[&str] = &["today", "week", "last_week", "month", "none"];

fn weekday(d: Date) -> i64 {
    i64::from(d.weekday().to_sunday_zero_offset())
}

/// Days from today to the week's last day (`daysLeftInWeek`; 0 = Sunday start).
pub fn days_left_in_week(today: Date, week_starts_on: u8) -> i64 {
    let last = (i64::from(week_starts_on) + 6) % 7;
    (last - weekday(today) + 7) % 7
}

fn day_choices(d: Option<Date>, today: Date, week_starts_on: u8) -> Vec<String> {
    let Some(d) = d else {
        return vec!["none".into()];
    };
    let offset = (d - today).get_days() as i64;
    if offset < 0 {
        return vec!["earlier".into()];
    }
    let mut out = vec![];
    if offset == 0 {
        out.push("today".into());
    }
    if offset <= days_left_in_week(today, week_starts_on) {
        out.push("week".into());
    }
    out
}

fn day_of(iso: Option<&str>, now: &ZonedDateTime) -> Option<Date> {
    day_in(iso?, now.time_zone())
}

/// Every Due choice a task meets (due today is also due this week). Its due day: `due_on`, else
/// `due_date`'s day in the reader's zone.
pub fn due_filter_values(task: &Task, now: &ZonedDateTime, week_starts_on: u8) -> Vec<String> {
    let due = task
        .due_on
        .as_deref()
        .and_then(|d| d.parse::<Date>().ok())
        .or_else(|| day_of(task.due_date.as_deref(), now));
    day_choices(due, now.date(), week_starts_on)
}

/// Every Scheduled choice a task meets: a time that passed today is both "today" and "drifted".
pub fn scheduled_filter_values(
    task: &Task,
    now: &ZonedDateTime,
    week_starts_on: u8,
) -> Vec<String> {
    let d = day_of(task.scheduled_at.as_deref(), now);
    let mut out: Vec<String> = day_choices(d, now.date(), week_starts_on)
        .into_iter()
        .filter(|v| v != "earlier")
        .collect();
    if is_drifted(task, now.timestamp()) {
        out.push("drifted".into());
    }
    out
}

/// Every Completed choice a task meets: this week and last week follow the week start, this
/// month is the calendar month.
pub fn completed_filter_values(
    task: &Task,
    now: &ZonedDateTime,
    week_starts_on: u8,
) -> Vec<String> {
    let Some(day) = day_of(task.completed_at.as_deref(), now) else {
        return vec!["none".into()];
    };
    let today = now.date();
    let back = (weekday(today) - i64::from(week_starts_on) + 7) % 7;
    let week_start = today
        .checked_sub(jiff::Span::new().days(back))
        .unwrap_or(today);
    let last_week_start = week_start
        .checked_sub(jiff::Span::new().days(7))
        .unwrap_or(week_start);
    let mut out = vec![];
    if day == today {
        out.push("today".into());
    }
    if day >= week_start && day <= today {
        out.push("week".into());
    }
    if day >= last_week_start && day < week_start {
        out.push("last_week".into());
    }
    if day.year() == today.year() && day.month() == today.month() {
        out.push("month".into());
    }
    out
}
