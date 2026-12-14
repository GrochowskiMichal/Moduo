//! Working on the Timeline's canvas (NT-47), ported one to one from `timeline-drag.ts`: what a
//! drag of a span does, what a click on an undated project row places, the edge scroll, ⇧T's
//! zoom, and how tasks' dates move (a due date, a session's time kept, a repeat's occurrence or
//! pattern), with the toast's words. Pure: no GPUI. Every move of tasks, one or several, is one
//! list of `BulkWrite`s, saved as one write with one Undo.

use std::sync::Arc;

use jiff::tz::TimeZone;
use jiff::{Span, Timestamp, ZonedDateTime};
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::due_on_to_local_instant;

pub use crate::bulk::RepeatChoice;
use crate::bulk::{day_word_of, due_day_of as due_key_of, shift_day_key, tasks_word};
use crate::repeat::recurrence::{change_pattern_rule, RecurrenceRule};
use crate::write_plan::BulkWrite;

use super::{key_of_day, Day, DaySpan, TimelineZoom, TIMELINE_ZOOMS};

/// Which part of a span a drag holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SpanEdge {
    Move,
    Start,
    End,
}

/// Pointer travel before a press turns into a drag (a click stays a click).
pub const DRAG_THRESHOLD_PX: f64 = 4.0;

/// A span after a drag of `delta` days on one of its parts; never inside out.
pub fn move_span(span: DaySpan, edge: SpanEdge, delta: Day) -> DaySpan {
    match edge {
        SpanEdge::Move => DaySpan {
            start: span.start + delta,
            end: span.end + delta,
        },
        SpanEdge::Start => DaySpan {
            start: (span.start + delta).min(span.end),
            end: span.end,
        },
        SpanEdge::End => DaySpan {
            start: span.start,
            end: (span.end + delta).max(span.start),
        },
    }
}

/// The span between two days, whichever way the pointer went.
pub fn drawn_span(a: Day, b: Day) -> DaySpan {
    DaySpan {
        start: a.min(b),
        end: a.max(b),
    }
}

/// How long a project's bar is when a click places one (7, 14, 30 or 90 days by zoom).
pub fn new_bar_days(zoom: TimelineZoom) -> Day {
    match zoom {
        TimelineZoom::Week => 7,
        TimelineZoom::Month => 14,
        TimelineZoom::Quarter => 30,
        TimelineZoom::Year => 90,
    }
}

/// A new bar from the clicked day, as long as the zoom suggests.
pub fn new_bar_span(day: Day, zoom: TimelineZoom) -> DaySpan {
    DaySpan {
        start: day,
        end: day + new_bar_days(zoom) - 1,
    }
}

/// A project's or section's dates as the server keeps them ("2026-10-13").
pub fn span_keys(span: DaySpan) -> (String, String) {
    (key_of_day(span.start), key_of_day(span.end))
}

/// The part of the scroller the canvas shows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScrollBox {
    pub left: f64,
    pub right: f64,
    pub top: f64,
    pub bottom: f64,
}

/// The default zone and top speed of the edge scroll.
pub const EDGE_ZONE: f64 = 48.0;
pub const EDGE_MAX: f64 = 24.0;

/// How far the view scrolls on a frame while a drag is near an edge: nothing in the middle,
/// faster the closer the pointer gets (and past the edge). Returns (dx, dy).
pub fn auto_scroll_step(pointer: (f64, f64), b: ScrollBox, zone: f64, max: f64) -> (f64, f64) {
    let speed = |gap: f64| {
        if gap >= zone {
            return 0.0;
        }
        let t = ((zone - gap) / zone).min(1.0);
        (t * t * max).round().max(1.0)
    };
    let (x, y) = pointer;
    let dx = if x - b.left < zone {
        -speed(x - b.left)
    } else if b.right - x < zone {
        speed(b.right - x)
    } else {
        0.0
    };
    let dy = if y - b.top < zone {
        -speed(y - b.top)
    } else if b.bottom - y < zone {
        speed(b.bottom - y)
    } else {
        0.0
    };
    (dx, dy)
}

/// The zoom at which `span` fits the canvas with a little room (⇧T): the current one when it
/// already fits (never zooms in), else the first one out that does; Year when nothing does.
pub fn fit_zoom(span: DaySpan, track_width: f64, current: TimelineZoom) -> TimelineZoom {
    let days = (span.end - span.start + 1) as f64;
    let from = TIMELINE_ZOOMS
        .iter()
        .position(|z| *z == current)
        .unwrap_or(0);
    TIMELINE_ZOOMS[from..]
        .iter()
        .copied()
        .find(|z| (days + 2.0) * z.day_width() <= track_width * 0.9)
        .unwrap_or(TimelineZoom::Year)
}

// ── Moving tasks ─────────────────────────────────────────────────────────────

pub type MoveLabel = Box<dyn Fn(usize) -> String>;

pub struct TaskMovePlan {
    pub writes: Vec<BulkWrite>,
    /// The toast's words once `n` of them changed.
    pub label: MoveLabel,
}

/// A local instant moved by whole days, its time of day kept (a session).
pub fn shift_instant(iso: &str, days: i64, tz: &TimeZone) -> String {
    let Ok(at) = iso.parse::<Timestamp>() else {
        return iso.to_string();
    };
    if days == 0 {
        return iso.to_string();
    }
    at.to_zoned_datetime(tz.clone())
        .checked_add(Span::new().days(days))
        .map(|z| z.timestamp().to_string())
        .unwrap_or_else(|_| iso.to_string())
}

/// Does moving this task's date touch a repeat's rule (and so ask first)?
pub fn asks_about_repeat(task: &Task, now: &ZonedDateTime) -> bool {
    task.recurrence.is_some() && due_key_of(task, now).is_some()
}

fn repeat_write(
    task: &Task,
    day: &str,
    rule: &RecurrenceRule,
    choice: RepeatChoice,
    tz: &TimeZone,
) -> BulkWrite {
    if choice == RepeatChoice::Pattern {
        let at = day
            .parse::<jiff::civil::Date>()
            .ok()
            .and_then(|d| d.to_zoned_datetime(tz.clone()).ok())
            .map(|z| z.timestamp());
        if let Some(at) = at {
            let zone = tz.iana_name().unwrap_or("UTC");
            return BulkWrite {
                task_id: task.id.clone(),
                recurrence: Some(Some(change_pattern_rule(rule, at, zone).to_value())),
                due_date: Some(due_on_to_local_instant(Some(day), tz)),
                ..BulkWrite::default()
            };
        }
    }
    BulkWrite {
        task_id: task.id.clone(),
        occurrence_on: Some(day.to_string()),
        ..BulkWrite::default()
    }
}

fn due_write(task: &Task, day: &str, tz: &TimeZone) -> BulkWrite {
    BulkWrite {
        task_id: task.id.clone(),
        due_date: Some(due_on_to_local_instant(Some(day), tz)),
        ..BulkWrite::default()
    }
}

/// Move tasks' dates by `shift` days (a drag, ⌥←/→): a due date moves; a task with only work
/// sessions moves its session (its time kept); a repeat moves just this occurrence, or its
/// pattern. Tasks with no date stay.
pub fn plan_shift(
    tasks: &[Arc<Task>],
    shift: i64,
    choice: RepeatChoice,
    now: &ZonedDateTime,
) -> TaskMovePlan {
    let tz = now.time_zone().clone();
    let mut writes = Vec::new();
    let mut days: Vec<String> = Vec::new();
    if shift != 0 {
        for task in tasks {
            if let Some(due) = due_key_of(task, now) {
                let day = shift_day_key(&due, shift as i32);
                if !days.contains(&day) {
                    days.push(day.clone());
                }
                let rule = task
                    .recurrence
                    .as_ref()
                    .and_then(RecurrenceRule::from_value);
                writes.push(match rule {
                    Some(rule) => repeat_write(task, &day, &rule, choice, &tz),
                    None => due_write(task, &day, &tz),
                });
            } else if let Some(at) = task.scheduled_at.as_deref() {
                let scheduled_at = shift_instant(at, shift, &tz);
                let day = moduo_contracts::task_rows::local_day_of(Some(&scheduled_at), &tz)
                    .unwrap_or_default();
                if !days.contains(&day) {
                    days.push(day);
                }
                writes.push(BulkWrite {
                    task_id: task.id.clone(),
                    scheduled_at: Some(scheduled_at),
                    ..BulkWrite::default()
                });
            }
        }
    }
    let now = now.clone();
    let label: MoveLabel = Box::new(move |n| {
        // One day for all of them: name it; else say how far.
        if let [day] = days.as_slice() {
            if !day.is_empty() {
                let word = day_word_of(day, &now);
                return if n == 1 {
                    format!("Moved to {word}")
                } else {
                    format!("Moved {} to {word}", tasks_word(n))
                };
            }
        }
        let size = shift.abs();
        let by = match size {
            1 => "a day".to_string(),
            7 => "a week".to_string(),
            _ => format!("{size} days"),
        };
        let way = if shift < 0 { "earlier" } else { "later" };
        format!("Moved {} {by} {way}", tasks_word(n))
    });
    TaskMovePlan { writes, label }
}

/// Put a task on a day (a click on its row, a drop from No date, the picker): its due date; a
/// repeat's occurrence, or its pattern.
pub fn plan_day(task: &Task, day: &str, choice: RepeatChoice, now: &ZonedDateTime) -> TaskMovePlan {
    let tz = now.time_zone().clone();
    let word = format!("Due {}", day_word_of(day, now));
    let label: MoveLabel = Box::new(move |_| word.clone());
    let current = due_key_of(task, now);
    if current.as_deref() == Some(day) {
        return TaskMovePlan {
            writes: Vec::new(),
            label,
        };
    }
    let rule = task
        .recurrence
        .as_ref()
        .and_then(RecurrenceRule::from_value);
    let write = match (rule, current) {
        (Some(rule), Some(_)) => repeat_write(task, day, &rule, choice, &tz),
        _ => due_write(task, day, &tz),
    };
    TaskMovePlan {
        writes: vec![write],
        label,
    }
}
