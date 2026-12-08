//! A late row's Move (`LateFixes`, REPLAN 23): Today or Tomorrow. A late due day moves its day; a
//! passed scheduled time moves to the same clock time on that day.

use jiff::Timestamp;
use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::is_late;
use moduo_ui::primitives::MenuModel;

use super::{at_local, day_after, due_change, item};
use crate::edit::OnEdit;
use crate::words::Clock;

/// Whether a row shows its fixes: its due day passed, as the web row's `isLate` reads it. A
/// drifted row (its scheduled time passed) shows none: drift has its own triage.
pub fn is_late_row(t: &Task, clock: &Clock) -> bool {
    let today = clock.now.date().to_string();
    is_late(t, &today, clock.now.time_zone())
}

fn moved(t: &Task, days: i64, clock: &Clock) -> TaskChange {
    let day = day_after(clock, days);
    let today = clock.now.date().to_string();
    if is_late(t, &today, clock.now.time_zone()) {
        return due_change(day, clock);
    }
    let clock_time = t
        .scheduled_at
        .as_deref()
        .and_then(|s| s.parse::<Timestamp>().ok())
        .map(|ts| ts.to_zoned_datetime(clock.now.time_zone().clone()))
        .map_or((9, 0), |z| (z.hour(), z.minute()));
    TaskChange {
        scheduled_at: Some(at_local(day, clock_time.0, clock_time.1, clock)),
        ..TaskChange::default()
    }
}

pub fn move_menu(t: &Task, clock: &Clock, on: &OnEdit) -> MenuModel {
    MenuModel::new(vec![
        item("move-today".into(), "Today", on, &t.id, moved(t, 0, clock)),
        item(
            "move-tomorrow".into(),
            "Tomorrow",
            on,
            &t.id,
            moved(t, 1, clock),
        ),
    ])
}
