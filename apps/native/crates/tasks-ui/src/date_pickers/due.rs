//! The due day (Today · Tomorrow · Next week · No date) and its time (`DueTimeValue`).

use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    dismiss_popover, Button, ButtonSize, ButtonVariant, Calendar, MenuItem, MenuModel,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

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

/// The row's due date panel (`DatePickerPanel` under `DateCell`): "Due date", Today · Tomorrow ·
/// Next week on a hairline, the month, and Clear while a day is set. A pick saves and closes.
/// The presets' words, in order (`DatePickerPanel`'s Today · Tomorrow · Next week).
const PRESETS: [&str; 3] = ["Today", "Tomorrow", "Next week"];

/// How much wider the panel is laid out than the web's: each preset's word is laid out a whole
/// pixel up (GPUI rounds a text box up), and the panel is as wide as its presets.
pub fn presets_rounding(
    window: &mut moduo_ui::gpui::Window,
    cx: &mut App,
) -> moduo_ui::gpui::Pixels {
    let extra: f32 = PRESETS
        .iter()
        .map(|w| {
            let w = moduo_ui::text::line_width(
                window,
                moduo_ui::text::Family::Display,
                Token::TextBase,
                Token::FontWeightMedium,
                w,
                cx,
            );
            w.ceil() - w
        })
        .sum();
    moduo_ui::gpui::px(extra)
}

pub fn due_panel(t: &Task, clock: &Clock, on: &OnEdit, cx: &mut App) -> AnyElement {
    let hairline = theme::color(cx, Token::Hairline);
    let save = |change: TaskChange| {
        let (on, id) = (on.clone(), t.id.clone());
        move |w: &mut moduo_ui::gpui::Window, cx: &mut App| {
            on(
                crate::edit::TaskEdit::Patch {
                    id: id.clone(),
                    change: change.clone(),
                },
                w,
                cx,
            );
            dismiss_popover(w, cx);
        }
    };
    let preset = |id: &'static str, label: &'static str, day| {
        Button::new(id, label)
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .on_click(save(due_change(day, clock)))
    };
    let shown: Option<jiff::civil::Date> = t
        .due_on
        .as_deref()
        .and_then(|d| d.get(..10))
        .and_then(|d| d.parse().ok());
    let pick = {
        let (on, id, clock) = (on.clone(), t.id.clone(), clock.clone());
        move |day, w: &mut moduo_ui::gpui::Window, cx: &mut App| {
            on(
                crate::edit::TaskEdit::Patch {
                    id: id.clone(),
                    change: due_change(day, &clock),
                },
                w,
                cx,
            );
            dismiss_popover(w, cx);
        }
    };
    let heading = text::font(
        div().px(sp(3.)).pt(sp(2.5)),
        Family::Sans,
        Token::TextXs,
        Token::FontWeightMedium,
        cx,
    )
    .text_color(theme::color(cx, Token::MutedForeground))
    .child("Due date");
    findable(div().id("due-panel").aria_label("Due date"))
        .flex()
        .flex_col()
        .child(heading)
        .child(
            div()
                .flex()
                .flex_wrap()
                .gap(sp(1.))
                .p(sp(2.))
                .border_b_1()
                .border_color(hairline)
                .child(preset("due-today", PRESETS[0], day_after(clock, 0)))
                .child(preset("due-tomorrow", PRESETS[1], day_after(clock, 1)))
                .child(preset("due-next-week", PRESETS[2], next_monday(clock))),
        )
        .child(
            findable(div().id("due-calendar")).child(
                Calendar::new("due-calendar-grid", shown)
                    .today(clock.now.date())
                    .on_select(pick),
            ),
        )
        .when(shown.is_some(), |el| {
            el.child(
                div()
                    .flex()
                    .border_t_1()
                    .border_color(hairline)
                    .p(sp(1.))
                    // The web's Clear is an inline-flex button in a block: its line box's strut
                    // sets a pixel under it (the footer is 36 px, not 35).
                    .pb(sp(1.25))
                    .child(
                        Button::new("due-clear", "Clear")
                            .leading(IconName::X)
                            .variant(ButtonVariant::Ghost)
                            .size(ButtonSize::Sm)
                            .quiet(true)
                            .on_click(save(TaskChange {
                                due_on: Some(None),
                                due_date: Some(None),
                                due_time: Some(None),
                                ..TaskChange::default()
                            })),
                    ),
            )
        })
        .into_any_element()
}
