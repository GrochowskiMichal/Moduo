//! When to work on it: later today, tomorrow, next week at 9:00, or unscheduled.

use crate::choices::{Choice, Choices};
use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;

use super::{at_local, day_after, item, next_monday};
use crate::words::Clock;

fn at(value: Option<String>) -> TaskChange {
    TaskChange {
        scheduled_at: Some(value),
        ..TaskChange::default()
    }
}

pub fn schedule_menu(t: &Task, clock: &Clock) -> Choices {
    let next_hour = (clock.now.hour() + 1).min(23);
    let mut items = vec![];
    if clock.now.hour() < 23 {
        items.push(item(
            "schedule-later-today".into(),
            "Later today",
            &t.id,
            at(at_local(day_after(clock, 0), next_hour, 0, clock)),
        ));
    }
    items.push(item(
        "schedule-tomorrow".into(),
        "Tomorrow",
        &t.id,
        at(at_local(day_after(clock, 1), 9, 0, clock)),
    ));
    items.push(item(
        "schedule-next-week".into(),
        "Next week",
        &t.id,
        at(at_local(next_monday(clock), 9, 0, clock)),
    ));
    if t.scheduled_at.is_some() {
        items.push(Choice::separator());
        items.push(item("schedule-none".into(), "Unschedule", &t.id, at(None)));
    }
    Choices::new(items)
}
