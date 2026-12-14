//! When to work on it: later today, tomorrow, next week at 9:00, or unscheduled.

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_ui::primitives::{MenuItem, MenuModel};

use super::{at_local, day_after, item, next_monday};
use crate::edit::OnEdit;
use crate::words::Clock;

fn at(value: Option<String>) -> TaskChange {
    TaskChange {
        scheduled_at: Some(value),
        ..TaskChange::default()
    }
}

pub fn schedule_menu(t: &Task, clock: &Clock, on: &OnEdit) -> MenuModel {
    let next_hour = (clock.now.hour() + 1).min(23);
    let mut items = vec![];
    if clock.now.hour() < 23 {
        items.push(item(
            "schedule-later-today".into(),
            "Later today",
            on,
            &t.id,
            at(at_local(day_after(clock, 0), next_hour, 0, clock)),
        ));
    }
    items.push(item(
        "schedule-tomorrow".into(),
        "Tomorrow",
        on,
        &t.id,
        at(at_local(day_after(clock, 1), 9, 0, clock)),
    ));
    items.push(item(
        "schedule-next-week".into(),
        "Next week",
        on,
        &t.id,
        at(at_local(next_monday(clock), 9, 0, clock)),
    ));
    if t.scheduled_at.is_some() {
        items.push(MenuItem::separator());
        items.push(item(
            "schedule-none".into(),
            "Unschedule",
            on,
            &t.id,
            at(None),
        ));
    }
    MenuModel::new(items)
}
