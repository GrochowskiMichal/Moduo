//! The due day (Today · Tomorrow · Next week · No date) and its time (`DueTimeValue`).

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_ui::primitives::{MenuItem, MenuModel};

use super::{day_after, due_change, item, next_monday};
use crate::edit::OnEdit;
use crate::words::Clock;

pub fn due_menu(t: &Task, clock: &Clock, on: &OnEdit) -> MenuModel {
    MenuModel::new(vec![
        item(
            "due-today".into(),
            "Today",
            on,
            &t.id,
            due_change(day_after(clock, 0), clock),
        ),
        item(
            "due-tomorrow".into(),
            "Tomorrow",
            on,
            &t.id,
            due_change(day_after(clock, 1), clock),
        ),
        item(
            "due-next-week".into(),
            "Next week",
            on,
            &t.id,
            due_change(next_monday(clock), clock),
        ),
        MenuItem::separator(),
        item(
            "due-none".into(),
            "No date",
            on,
            &t.id,
            // Clearing clears the day, its instant and its time: nothing set, not today.
            TaskChange {
                due_on: Some(None),
                due_date: Some(None),
                due_time: Some(None),
                ..TaskChange::default()
            },
        ),
    ])
}

/// Times of day a due day can carry.
const TIMES: [(&str, &str); 3] = [
    ("09:00", "9:00 AM"),
    ("12:00", "12:00 PM"),
    ("17:00", "5:00 PM"),
];

pub fn due_time_menu(t: &Task, _clock: &Clock, on: &OnEdit) -> MenuModel {
    let mut items: Vec<MenuItem> = TIMES
        .iter()
        .map(|(v, label)| {
            item(
                format!("due-time-{v}"),
                label,
                on,
                &t.id,
                TaskChange {
                    due_time: Some(Some((*v).into())),
                    ..TaskChange::default()
                },
            )
        })
        .collect();
    items.push(MenuItem::separator());
    items.push(item(
        "due-time-none".into(),
        "No time",
        on,
        &t.id,
        TaskChange {
            due_time: Some(None),
            ..TaskChange::default()
        },
    ));
    MenuModel::new(items)
}
