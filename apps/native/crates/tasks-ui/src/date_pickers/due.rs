//! The due day (Today · Tomorrow · Next week · No date) and its time (`DueTimeValue`).

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_ui::rune::{self, El};

use super::{day_after, due_change, item, next_monday};
use crate::choices::{Choice, Choices};
use crate::host::TasksHost;
use crate::words::Clock;

pub fn due_menu(t: &Task, clock: &Clock) -> Choices {
    Choices::new(vec![
        item(
            "due-today".into(),
            "Today",
            &t.id,
            due_change(day_after(clock, 0), clock),
        ),
        item(
            "due-tomorrow".into(),
            "Tomorrow",
            &t.id,
            due_change(day_after(clock, 1), clock),
        ),
        item(
            "due-next-week".into(),
            "Next week",
            &t.id,
            due_change(next_monday(clock), clock),
        ),
        Choice::separator(),
        item(
            "due-none".into(),
            "No date",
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

pub fn due_time_menu(t: &Task, _clock: &Clock) -> Choices {
    let mut items: Vec<Choice> = TIMES
        .iter()
        .map(|(v, label)| {
            item(
                format!("due-time-{v}"),
                label,
                &t.id,
                TaskChange {
                    due_time: Some(Some((*v).into())),
                    ..TaskChange::default()
                },
            )
        })
        .collect();
    items.push(Choice::separator());
    items.push(item(
        "due-time-none".into(),
        "No time",
        &t.id,
        TaskChange {
            due_time: Some(None),
            ..TaskChange::default()
        },
    ));
    Choices::new(items)
}

/// The row's due date panel (`DatePickerPanel` under `DateCell`): "Due date", Today · Tomorrow ·
/// Next week on a hairline, the month, and Clear while a day is set. A pick saves and closes.
/// The presets (id, word, the day it sets), in order.
pub fn due_panel_presets(clock: &Clock) -> [(&'static str, &'static str, jiff::civil::Date); 3] {
    [
        ("due-today", "Today", day_after(clock, 0)),
        ("due-tomorrow", "Tomorrow", day_after(clock, 1)),
        ("due-next-week", "Next week", next_monday(clock)),
    ]
}

/// The panel's Clear (shown while a day is set): clears the day, its instant and its time.
pub fn due_clear() -> TaskChange {
    TaskChange {
        due_on: Some(None),
        due_date: Some(None),
        due_time: Some(None),
        ..TaskChange::default()
    }
}

/// The day the panel's month shows selected.
pub fn shown_day(t: &Task) -> Option<jiff::civil::Date> {
    t.due_on
        .as_deref()
        .and_then(|d| d.get(..10))
        .and_then(|d| d.parse().ok())
}

/// The panel: presets, the month (`Calendar`), Clear. A pick sends
/// `TaskEdit::Patch { change: due_change(day) }` and closes the popover.
pub fn due_panel_view<S: TasksHost>(_t: &Task, _clock: &Clock) -> El {
    // TODO(rune-port): draw (old `date_pickers/due.rs` `due_panel`).
    rune::text("Due date")
}
