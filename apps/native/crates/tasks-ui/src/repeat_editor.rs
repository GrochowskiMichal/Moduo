//! A task's repeat (NT-42; `task-detail-pickers.tsx` RepeatValue, CustomRepeat, RepeatHistory and
//! `repeat-move-dialog.tsx`): presets, a custom rule (every N, weekdays, monthly by day), the
//! cycle history, and the "this one or the series" choice when an occurrence moves.
//!
//! The trap: the server computes the next occurrence; the editor only writes the rule, anchored to
//! the task's date or 9:00 today.

use std::rc::Rc;

use jiff::Timestamp;
use moduo_tasks_core::recurrence::RecurrenceRule;
use moduo_tasks_core::repeat::{
    default_spec, nine_today, recurrence_from_preset, rule_from_spec, MonthlyRule,
    RecurrencePreset, RepeatFrequency, RepeatSpec, WEEKDAYS,
};
use moduo_tasks_core::repeat_history::{cycle_line, TaskCycle};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, SharedString, Subscription, Window};
use moduo_ui::primitives::{Button, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::theme;
use serde_json::Value;

use crate::words::Clock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MoveScope {
    ThisOne,
    Series,
}

#[derive(Clone, Debug, PartialEq)]
pub enum RepeatIntent {
    /// The task's rule, or None to stop repeating.
    Set {
        task_id: String,
        rule: Option<Value>,
    },
    MoveOccurrence {
        task_id: String,
        day: String,
        scope: MoveScope,
    },
}

pub type OnRepeatIntent = Rc<dyn Fn(RepeatIntent, &mut Window, &mut App)>;

pub struct RepeatEditor {
    task_id: String,
    anchor: Option<Timestamp>,
    clock: Clock,
    spec: RepeatSpec,
    history: Vec<TaskCycle>,
    me: Option<String>,
    moving: Option<String>,
    interval: Option<(Entity<TextField>, Subscription)>,
    on_intent: Option<OnRepeatIntent>,
}

const PRESET_IDS: [&str; 4] = ["daily", "weekdays", "weekly", "monthly"];

impl RepeatEditor {
    pub fn new(
        task_id: String,
        rule: Option<RecurrenceRule>,
        anchor: Option<Timestamp>,
        clock: Clock,
    ) -> Self {
        let spec = default_spec(rule.as_ref(), clock.now.date());
        Self {
            task_id,
            anchor,
            clock,
            spec,
            history: Vec::new(),
            me: None,
            moving: None,
            interval: None,
            on_intent: None,
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(RepeatIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn set_history(
        &mut self,
        history: Vec<TaskCycle>,
        me: Option<String>,
        cx: &mut Context<Self>,
    ) {
        self.history = history;
        self.me = me;
        cx.notify();
    }

    /// An occurrence was dropped on `day`: ask whether it moves alone or with the series.
    pub fn ask_move(&mut self, day: String, cx: &mut Context<Self>) {
        self.moving = Some(day);
        cx.notify();
    }

    fn anchor(&self) -> Timestamp {
        self.anchor
            .unwrap_or_else(|| nine_today(self.clock.now.timestamp(), self.clock.now.time_zone()))
    }

    fn say(&self, intent: RepeatIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn set(&self, rule: Option<RecurrenceRule>, window: &mut Window, cx: &mut App) {
        let intent = RepeatIntent::Set {
            task_id: self.task_id.clone(),
            rule: rule.map(|r| r.to_value()),
        };
        self.say(intent, window, cx);
    }

    fn frequency(&mut self, f: RepeatFrequency, cx: &mut Context<Self>) {
        self.spec.frequency = f;
        match f {
            RepeatFrequency::Weekly => self.spec.weekdays.clear(),
            RepeatFrequency::Monthly => {
                let day = self
                    .anchor()
                    .to_zoned_datetime(self.clock.now.time_zone().clone())
                    .day();
                self.spec.monthly = MonthlyRule::Day(i64::from(day));
            }
            _ => {}
        }
        cx.notify();
    }

    fn interval_field(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<TextField> {
        if let Some((f, _)) = &self.interval {
            return f.clone();
        }
        let value = self.spec.interval.to_string();
        let field = cx.new(|cx| {
            let mut f = TextField::single_line("repeat-custom-interval", window, cx);
            f.set_value(value, window, cx);
            f
        });
        let sub = cx.subscribe_in(&field, window, |e, _, ev: &TextFieldEvent, _, cx| {
            if let TextFieldEvent::Commit(v) | TextFieldEvent::Change(v) = ev {
                if let Ok(n) = v.trim().parse::<i64>() {
                    if n >= 1 {
                        e.spec.interval = n;
                        cx.notify();
                    }
                }
            }
        });
        self.interval = Some((field.clone(), sub));
        field
    }

    fn button(
        &self,
        id: String,
        label: impl Into<SharedString>,
        cx: &mut Context<Self>,
        f: impl Fn(&mut Self, &mut Window, &mut Context<Self>) + 'static,
    ) -> Button {
        let me = cx.entity().downgrade();
        Button::new(SharedString::from(id), label.into()).on_click(move |w, cx| {
            me.update(cx, |e, cx| f(e, w, cx)).ok();
        })
    }
}

impl Render for RepeatEditor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let mut presets = div().flex().flex_wrap().gap(sp(1.));
        for (preset, id) in RecurrencePreset::ALL.into_iter().zip(PRESET_IDS) {
            presets = presets.child(self.button(
                format!("repeat-preset-{id}"),
                preset.label(),
                cx,
                move |e, w, cx| {
                    let rule = recurrence_from_preset(preset, e.anchor());
                    e.set(Some(rule), w, cx);
                },
            ));
        }
        presets = presets.child(self.button(
            "repeat-none".into(),
            "Don’t repeat",
            cx,
            |e, w, cx| e.set(None, w, cx),
        ));

        let mut custom = div().flex().flex_col().gap(sp(1.));
        let mut freqs = div().flex().gap(sp(1.));
        for (f, id, word) in [
            (RepeatFrequency::Daily, "daily", "Daily"),
            (RepeatFrequency::Weekly, "weekly", "Weekly"),
            (RepeatFrequency::Monthly, "monthly", "Monthly"),
            (RepeatFrequency::Yearly, "yearly", "Yearly"),
        ] {
            freqs = freqs.child(self.button(
                format!("repeat-custom-{id}"),
                word,
                cx,
                move |e, _, cx| e.frequency(f, cx),
            ));
        }
        let interval = self.interval_field(window, cx);
        custom = custom.child(freqs).child(
            div()
                .flex()
                .items_center()
                .gap(sp(1.))
                .child("Every")
                .child(div().w(sp(12.)).child(interval)),
        );
        if self.spec.frequency == RepeatFrequency::Weekly {
            let mut days = div().flex().gap(sp(1.));
            for d in WEEKDAYS {
                let on = self.spec.weekdays.contains(&d);
                let code = d.code();
                let word = if on {
                    code.to_string()
                } else {
                    code.to_lowercase()
                };
                days = days.child(self.button(
                    format!("repeat-custom-day-{}", code.to_lowercase()),
                    word,
                    cx,
                    move |e, _, cx| {
                        if let Some(i) = e.spec.weekdays.iter().position(|x| *x == d) {
                            e.spec.weekdays.remove(i);
                        } else {
                            e.spec.weekdays.push(d);
                            e.spec.weekdays.sort();
                        }
                        cx.notify();
                    },
                ));
            }
            custom = custom.child(days);
        }
        custom = custom.child(
            self.button("repeat-custom-save".into(), "Save", cx, |e, w, cx| {
                let rule = rule_from_spec(&e.spec, e.anchor());
                e.set(Some(rule), w, cx);
            }),
        );

        let mut history = div().flex().flex_col().gap(sp(0.5));
        let (now, tz) = (
            self.clock.now.timestamp(),
            self.clock.now.time_zone().clone(),
        );
        for (i, c) in self.history.iter().enumerate() {
            let line = cycle_line(c, self.me.as_deref(), |_| None, now, &tz);
            let mut text = format!("{} · {}", line.day, line.what);
            if let Some(m) = line.mine {
                text = format!("{text} · {m}");
            }
            history = history.child(
                findable(
                    div()
                        .id(SharedString::from(format!("repeat-history-{i}")))
                        .aria_label(SharedString::from(text.clone())),
                )
                .text_color(muted)
                .child(text),
            );
        }

        let mut root = div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .child(presets)
            .child(custom)
            .child(history);
        if let Some(day) = self.moving.clone() {
            let (d1, d2) = (day.clone(), day);
            root = root.child(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(1.))
                    .child("Move just this occurrence, or the whole series?")
                    .child(self.button(
                        "repeat-move-this".into(),
                        "This one",
                        cx,
                        move |e, w, cx| {
                            e.moving = None;
                            e.say(
                                RepeatIntent::MoveOccurrence {
                                    task_id: e.task_id.clone(),
                                    day: d1.clone(),
                                    scope: MoveScope::ThisOne,
                                },
                                w,
                                cx,
                            );
                            cx.notify();
                        },
                    ))
                    .child(self.button(
                        "repeat-move-series".into(),
                        "All occurrences",
                        cx,
                        move |e, w, cx| {
                            e.moving = None;
                            e.say(
                                RepeatIntent::MoveOccurrence {
                                    task_id: e.task_id.clone(),
                                    day: d2.clone(),
                                    scope: MoveScope::Series,
                                },
                                w,
                                cx,
                            );
                            cx.notify();
                        },
                    )),
            );
        }
        root
    }
}
