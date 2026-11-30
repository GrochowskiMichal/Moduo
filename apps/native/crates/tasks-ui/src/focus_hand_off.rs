//! Hand off (W on the Now card; `focus-hand-off.tsx`): the task waits on someone or something, with
//! an optional check-back (one of my reminders) and a note of where I left off (a comment). Two
//! steps, both on the keyboard: pick who or what (⏎), then ⏎ hands it off.
//!
//! The traps this file exists for:
//!   - **It reports, the owner writes**: Hand off and Cancel come back as a `HandOffEvent`.
//!   - **The check-back is optional** (None by default); its time is read when you hand off.
//!   - **People to wait on need the workspace's members**, which the native app doesn't read yet:
//!     only "Something else" (what you type) is offered.

use std::rc::Rc;

use jiff::civil::Weekday;
use jiff::{SignedDuration, Timestamp, ZonedDateTime};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, SharedString, Subscription, Window};
use moduo_ui::primitives::{
    Button, ButtonVariant, SegmentedControl, SegmentedSize, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::words::Clock;

/// What a hand-off writes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandOff {
    /// Who or what the task now waits on.
    pub target: String,
    /// When to check back (ISO), or None for none.
    pub check_back_at: Option<String>,
    /// Where I left off; becomes a comment on the task (empty: none).
    pub note: String,
}

/// The check-back choices (value, label): none by default.
pub const CHECK_BACKS: [(&str, &str); 5] = [
    ("none", "None"),
    ("30m", "30m"),
    ("2h", "2h"),
    ("tomorrow", "Tomorrow"),
    ("week", "Next week"),
];

/// When a check-back lands (`checkBackAt`): in half an hour, in two hours, tomorrow at 9:00, or at
/// 9:00 on the first day of next week.
pub fn check_back_at(
    choice: &str,
    now: &ZonedDateTime,
    week_starts_on: Weekday,
) -> Option<Timestamp> {
    match choice {
        "30m" => {
            return now
                .timestamp()
                .checked_add(SignedDuration::from_mins(30))
                .ok()
        }
        "2h" => {
            return now
                .timestamp()
                .checked_add(SignedDuration::from_hours(2))
                .ok()
        }
        "tomorrow" | "week" => {}
        _ => return None,
    }
    let tomorrow = now.date().tomorrow().ok()?;
    let day = if choice == "week" {
        let ahead = (i16::from(week_starts_on.to_monday_zero_offset())
            - i16::from(tomorrow.weekday().to_monday_zero_offset())
            + 7)
            % 7;
        tomorrow.checked_add(jiff::Span::new().days(ahead)).ok()?
    } else {
        tomorrow
    };
    day.at(9, 0, 0, 0)
        .to_zoned_datetime(now.time_zone().clone())
        .ok()
        .map(|z| z.timestamp())
}

/// What the form answers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HandOffEvent {
    Submit(HandOff),
    Cancel,
}

pub type OnHandOff = Rc<dyn Fn(HandOffEvent, &mut Window, &mut App)>;

pub struct HandOffForm {
    clock: Clock,
    query: Entity<TextField>,
    note: Entity<TextField>,
    target: Option<String>,
    check_back: String,
    on_event: Option<OnHandOff>,
    _subs: Vec<Subscription>,
}

impl HandOffForm {
    pub fn new(clock: Clock, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let query = cx.new(|cx| {
            TextField::single_line("hand-off-query", window, cx).placeholder("Waiting on…")
        });
        let note = cx.new(|cx| {
            TextField::single_line("hand-off-note", window, cx)
                .placeholder("Where you left off (optional)")
        });
        let subs = vec![
            cx.subscribe_in(&query, window, |f, _, e: &TextFieldEvent, w, cx| {
                if let TextFieldEvent::Cancel = e {
                    f.say(HandOffEvent::Cancel, w, cx);
                }
                if let TextFieldEvent::Commit(v) = e {
                    let typed = v.trim().to_string();
                    if !typed.is_empty() {
                        f.choose(typed, w, cx);
                    }
                }
                cx.notify();
            }),
            cx.subscribe_in(&note, window, |f, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(_) => f.submit(w, cx),
                TextFieldEvent::Cancel => f.say(HandOffEvent::Cancel, w, cx),
                TextFieldEvent::Change(_) => {}
            }),
        ];
        Self {
            clock,
            query,
            note,
            target: None,
            check_back: "none".into(),
            on_event: None,
            _subs: subs,
        }
    }

    pub fn on_event(&mut self, f: impl Fn(HandOffEvent, &mut Window, &mut App) + 'static) {
        self.on_event = Some(Rc::new(f));
    }

    /// The step's field takes the keyboard.
    pub fn focus(&self, window: &mut Window, cx: &mut App) {
        let field = if self.target.is_some() {
            &self.note
        } else {
            &self.query
        };
        field.read(cx).focus_handle(cx).focus(window, cx);
    }

    fn say(&self, event: HandOffEvent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_event.clone() {
            window.defer(cx, move |w, cx| f(event, w, cx));
        }
    }

    fn choose(&mut self, target: String, window: &mut Window, cx: &mut Context<Self>) {
        self.target = Some(target.chars().take(200).collect());
        cx.notify();
        let me = cx.entity().downgrade();
        window.defer(cx, move |w, cx| {
            me.update(cx, |f, cx| f.focus(w, cx)).ok();
        });
    }

    fn submit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(target) = self.target.clone() else {
            return;
        };
        // A fresh clock: the form may have been open a while.
        let now = moduo_ui::clock::now().with_time_zone(self.clock.now.time_zone().clone());
        let at = check_back_at(&self.check_back, &now, Weekday::Monday);
        let note = self.note.read(cx).value(cx).trim().to_string();
        self.say(
            HandOffEvent::Submit(HandOff {
                target,
                check_back_at: at.map(|t| t.to_string()),
                note,
            }),
            window,
            cx,
        );
    }

    fn pick_step(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let typed = self.query.read(cx).value(cx).trim().to_string();
        let mut col = div()
            .flex()
            .flex_col()
            .gap(sp(2.))
            .child(self.query.clone());
        if typed.is_empty() {
            col = col.child(
                div()
                    .text_color(muted)
                    .child("Type what you’re waiting on."),
            );
        } else {
            let pick = typed.clone();
            col = col
                .child(div().text_color(muted).child("Something else"))
                .child(
                    findable(
                        div()
                            .id("hand-off-typed")
                            .aria_label(SharedString::from(typed.clone())),
                    )
                    .px(sp(2.))
                    .py(sp(1.))
                    .rounded(theme::px(cx, Token::RadiusMd))
                    .text_color(theme::color(cx, Token::Foreground))
                    .child(typed)
                    .on_click(cx.listener(move |f, _, w, cx| f.choose(pick.clone(), w, cx))),
                );
        }
        col
    }

    fn details_step(&self, target: &str, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let me = cx.entity().downgrade();
        let mut segments = SegmentedControl::new("hand-off-check-back", self.check_back.clone())
            .size(SegmentedSize::Sm)
            .on_change(move |v, _, cx| {
                let v = v.to_string();
                me.update(cx, |f, cx| {
                    f.check_back = v;
                    cx.notify();
                })
                .ok();
            });
        for (value, label) in CHECK_BACKS {
            segments = segments.item(value, label);
        }
        let (change, cancel, submit) = (
            cx.entity().downgrade(),
            cx.entity().downgrade(),
            cx.entity().downgrade(),
        );
        div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(1.5))
                    .child(
                        findable(
                            div()
                                .id("hand-off-target")
                                .aria_label(SharedString::from(format!("Waiting on {target}"))),
                        )
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .gap(sp(1.5))
                        .child(div().text_color(muted).child("Waiting on"))
                        .child(div().text_color(fg).child(target.to_string())),
                    )
                    .child(
                        Button::new("hand-off-change", "Change")
                            .variant(ButtonVariant::Ghost)
                            .on_click(move |w, cx| {
                                change
                                    .update(cx, |f, cx| {
                                        f.target = None;
                                        cx.notify();
                                        let me = cx.entity().downgrade();
                                        w.defer(cx, move |w, cx| {
                                            me.update(cx, |f, cx| f.focus(w, cx)).ok();
                                        });
                                    })
                                    .ok();
                            }),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.5))
                    .child(div().text_color(muted).child("Check back"))
                    .child(segments),
            )
            .child(self.note.clone())
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_end()
                    .gap(sp(2.))
                    .child(
                        Button::new("hand-off-cancel", "Cancel")
                            .variant(ButtonVariant::Ghost)
                            .on_click(move |w, cx| {
                                cancel
                                    .update(cx, |f, cx| f.say(HandOffEvent::Cancel, w, cx))
                                    .ok();
                            }),
                    )
                    .child(
                        Button::new("hand-off-submit", "Hand off").on_click(move |w, cx| {
                            submit.update(cx, |f, cx| f.submit(w, cx)).ok();
                        }),
                    ),
            )
    }
}

impl Render for HandOffForm {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let body = match self.target.clone() {
            None => self.pick_step(cx).into_any_element(),
            Some(target) => self.details_step(&target, cx).into_any_element(),
        };
        div()
            .flex()
            .flex_col()
            .gap(sp(2.))
            .child(
                div()
                    .text_color(theme::color(cx, Token::MutedForeground))
                    .child("Keep it going while you wait: it moves to In flight"),
            )
            .child(body)
    }
}
