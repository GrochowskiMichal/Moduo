//! The date pickers (`task-detail-pickers.tsx`, NT-22), one file each: the due day and its time, the
//! scheduled time, the estimate, and a late row's Move. Each item reports a `TaskEdit::Patch`;
//! the scheduled time goes through the write plan, which sends it as the reschedule op when the
//! task already had one (`scheduleTaskAt`).
//!
//! The traps: a due day is a calendar day in the person's zone (its instant is that day's local
//! midnight); clearing a date clears it ("nothing set"), never today.

mod due;
mod estimate;
mod late;
mod schedule;
mod sessions;

pub use due::{due_clear, due_menu, due_panel_presets, due_panel_view, due_time_menu, shown_day};
pub use estimate::estimate_menu;
pub use late::{is_late_row, move_menu};
pub use schedule::schedule_menu;
pub use sessions::{
    add_session_menu, is_paused, reminder_label, reminder_menu, session_menu, sessions_menu,
};

use crate::choices::Choice;
use jiff::civil::{Date, Time};
use moduo_contracts::task_rows::{due_on_to_local_instant, iso_string};
use moduo_tasks_core::change::TaskChange;

use crate::edit::TaskEdit;
use crate::words::Clock;

/// A row whose pick patches the task.
pub(crate) fn item(id: String, label: &str, task_id: &str, change: TaskChange) -> Choice {
    Choice::action(id, label.to_string()).edit(TaskEdit::Patch {
        id: task_id.into(),
        change,
    })
}

/// Days from today in the person's zone.
pub(crate) fn day_after(clock: &Clock, days: i64) -> Date {
    let today = clock.now.date();
    today
        .checked_add(jiff::Span::new().days(days))
        .unwrap_or(today)
}

/// The next Monday after today.
pub(crate) fn next_monday(clock: &Clock) -> Date {
    let today = clock.now.date();
    let ahead = 7 - today.weekday().to_monday_zero_offset() as i64;
    day_after(clock, ahead)
}

/// A due day's change: the day and its local midnight.
pub(crate) fn due_change(day: Date, clock: &Clock) -> TaskChange {
    let s = day.to_string();
    TaskChange {
        due_date: Some(due_on_to_local_instant(Some(&s), clock.now.time_zone())),
        due_on: Some(Some(s)),
        ..TaskChange::default()
    }
}

/// A local clock time on a day, as the instant the server stores.
pub(crate) fn at_local(day: Date, hour: i8, minute: i8, clock: &Clock) -> Option<String> {
    // `Date::at` panics on a time past the day (a 22:xx "later today" slot ends at 24:00):
    // a slot that doesn't fit the day is no choice at all.
    let time = Time::new(hour, minute, 0, 0).ok()?;
    let z = day
        .to_datetime(time)
        .to_zoned_datetime(clock.now.time_zone().clone())
        .ok()?;
    Some(iso_string(z.timestamp()))
}
