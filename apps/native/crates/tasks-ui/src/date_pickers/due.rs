//! The due day (Today · Tomorrow · Next week · No date) and its time (`DueTimeValue`).

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_tokens::Token;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, Calendar, CalendarState};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName};

use super::{day_after, due_change, item, next_monday};
use crate::choices::{Choice, Choices};
use crate::edit::TaskEdit;
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;
use crate::words::Clock;
use crate::TasksIntent;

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

/// Saves a due change on `id` and closes the row's picker.
fn save(t: &mut TasksUi, id: &str, change: TaskChange) {
    t.out.push(TasksIntent::Edit(TaskEdit::Patch {
        id: id.to_string(),
        change,
    }));
    t.list.close_picker();
}

fn cal_lens<S: TasksHost>(s: &mut S) -> &mut CalendarState {
    &mut s.tasks().list.menus.due_cal
}

/// The panel: presets, the month (`Calendar`), Clear. A pick sends
/// `TaskEdit::Patch { change: due_change(day) }` and closes the popover.
pub fn due_panel_view<S: TasksHost>(ui: &TasksUi, task: &Task) -> El {
    let clock = &ui.ctx.clock;
    let hairline = theme::c(Token::Hairline);
    let presets = due_panel_presets(clock).map(|(key, word, day)| {
        let (id, change) = (task.id.clone(), due_change(day, clock));
        Button::new(word)
            .key(key)
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .on_press(on::<S>(move |t| save(t, &id, change.clone())))
            .build()
    });
    let shown = shown_day(task);
    let id = task.id.clone();
    let calendar = Calendar::new(
        "due-calendar-grid",
        shown,
        &ui.list.menus.due_cal,
        cal_lens::<S>,
    )
    .today(clock.now.date())
    .on_select(move |s: &mut S, day, tx: &mut Tx| {
        let id = id.clone();
        on_tx::<S>(move |t| {
            let change = due_change(day, &t.ctx.clock);
            save(t, &id, change)
        })(s, tx)
    })
    .build();
    let heading = text::styled(
        "Due date",
        text::font(Family::Sans, Token::TextXs, Token::FontWeightMedium),
        Token::MutedForeground,
    );
    let mut panel = rune::col()
        .key("due-panel")
        .label("Due date")
        .child(rune::row().px(sp(3.)).pt(sp(2.5)).child(heading))
        .child(
            rune::row()
                .flex_wrap()
                .gap(sp(1.))
                .padding(sp(2.))
                .border_sides([0.0, 0.0, 1.0, 0.0], hairline)
                .border_layout()
                .children(presets),
        )
        .child(rune::col().key("due-calendar").child(calendar));
    if shown.is_some() {
        let id = task.id.clone();
        panel = panel.child(
            rune::row()
                .border_sides([1.0, 0.0, 0.0, 0.0], hairline)
                .border_layout()
                .padding(sp(1.))
                // The web's Clear is an inline-flex button in a block: its line box's strut sets
                // a pixel under it (the footer is 36 px, not 35).
                .pb(sp(1.25))
                .child(
                    Button::new("Clear")
                        .key("due-clear")
                        .leading(IconName::X)
                        .variant(ButtonVariant::Ghost)
                        .size(ButtonSize::Sm)
                        .quiet(true)
                        .on_press(on::<S>(move |t| save(t, &id, due_clear())))
                        .build(),
                ),
        );
    }
    panel
}
