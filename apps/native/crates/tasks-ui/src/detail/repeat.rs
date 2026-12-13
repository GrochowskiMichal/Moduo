//! A task's repeat (NT-42, NT-52; `task-detail-pickers.tsx` RepeatValue, CustomRepeat,
//! RepeatHistory and `repeat-move-dialog.tsx`): presets, a custom rule (every N, weekdays, monthly
//! by day), the cycle history, and the "this one or the series" choice when an occurrence moves.
//! Each ask goes out as the `TaskEdit` the app runs (`repeat_edit`).
//!
//! The traps: the server computes the next occurrence; the editor only writes the rule, anchored
//! to the task's date or 9:00 today. "This one or the series" is per occurrence, so the series
//! moves the task's own due day (old `repeat_editor.rs`, `detail_extras.rs`).

use jiff::Timestamp;
use moduo_contracts::model::Task;
use moduo_tasks_core::repeat::history::{cycle_line, TaskCycle};
use moduo_tasks_core::repeat::recurrence::RecurrenceRule;
use moduo_tasks_core::repeat::{
    default_spec, nine_today, recurrence_from_preset, rule_from_spec, MonthlyRule,
    RecurrencePreset, RepeatFrequency, RepeatSpec, WeekdayCode, WEEKDAYS,
};
use moduo_ui::rune::TextEdit;

use crate::edit::TaskEdit;
use crate::intent::{MoveScope, RepeatIntent, TasksIntent};
use crate::ui::{Ctx, Out};
use crate::words::Clock;

/// The presets' element ids, in `RecurrencePreset::ALL`'s order.
pub const PRESET_IDS: [&str; 4] = ["daily", "weekdays", "weekly", "monthly"];

/// The custom form's frequencies: value, id, word.
pub const FREQUENCIES: [(RepeatFrequency, &str, &str); 4] = [
    (RepeatFrequency::Daily, "daily", "Daily"),
    (RepeatFrequency::Weekly, "weekly", "Weekly"),
    (RepeatFrequency::Monthly, "monthly", "Monthly"),
    (RepeatFrequency::Yearly, "yearly", "Yearly"),
];

/// The question when an occurrence moves.
pub const MOVE_QUESTION: &str = "Move just this occurrence, or the whole series?";

/// A repeat intent as the edit the owner runs.
pub fn repeat_edit(intent: RepeatIntent, clock: &Clock) -> TaskEdit {
    match intent {
        RepeatIntent::Set { task_id, rule } => TaskEdit::SetRepeat { id: task_id, rule },
        RepeatIntent::MoveOccurrence {
            task_id,
            day,
            scope: MoveScope::ThisOne,
        } => TaskEdit::MoveOccurrence {
            id: task_id,
            due_on: day,
        },
        RepeatIntent::MoveOccurrence {
            task_id,
            day,
            scope: MoveScope::Series,
        } => TaskEdit::Patch {
            id: task_id,
            change: day
                .parse()
                .map(|d| crate::date_pickers::due_change(d, clock))
                .unwrap_or_default(),
        },
    }
}

/// The editor, for the task it was made for.
pub struct RepeatState {
    pub task_id: String,
    anchor: Option<Timestamp>,
    pub spec: RepeatSpec,
    pub history: Vec<TaskCycle>,
    /// The occurrence day being moved, while "this one or the series" is asked.
    pub moving: Option<String>,
    /// "Every [n]": its draft.
    pub interval: TextEdit,
}

impl RepeatState {
    pub fn new(t: &Task, clock: &Clock) -> Self {
        let rule = t.recurrence.as_ref().and_then(RecurrenceRule::from_value);
        let anchor = t
            .due_date
            .as_deref()
            .or(t.scheduled_at.as_deref())
            .and_then(|s| s.parse().ok());
        let spec = default_spec(rule.as_ref(), clock.now.date());
        Self {
            task_id: t.id.clone(),
            anchor,
            interval: TextEdit::new(spec.interval.to_string()),
            spec,
            history: Vec::new(),
            moving: None,
        }
    }

    fn anchor(&self, clock: &Clock) -> Timestamp {
        self.anchor
            .unwrap_or_else(|| nine_today(clock.now.timestamp(), clock.now.time_zone()))
    }

    fn say(&self, intent: RepeatIntent, ctx: &Ctx, out: &mut Out) {
        if *ctx.can_edit {
            out.push(TasksIntent::Edit(repeat_edit(intent, &ctx.clock)));
        }
    }

    fn set(&self, rule: Option<RecurrenceRule>, ctx: &Ctx, out: &mut Out) {
        let intent = RepeatIntent::Set {
            task_id: self.task_id.clone(),
            rule: rule.map(|r| r.to_value()),
        };
        self.say(intent, ctx, out);
    }

    /// A preset pressed: its rule, anchored.
    pub fn preset(&mut self, preset: RecurrencePreset, ctx: &Ctx, out: &mut Out) {
        let rule = recurrence_from_preset(preset, self.anchor(&ctx.clock));
        self.set(Some(rule), ctx, out);
    }

    /// "Don’t repeat".
    pub fn none(&mut self, ctx: &Ctx, out: &mut Out) {
        self.set(None, ctx, out);
    }

    /// A custom frequency: Weekly starts with no days (the anchor's), Monthly on the anchor's day.
    pub fn frequency(&mut self, f: RepeatFrequency, ctx: &Ctx) {
        self.spec.frequency = f;
        match f {
            RepeatFrequency::Weekly => self.spec.weekdays.clear(),
            RepeatFrequency::Monthly => {
                let day = self
                    .anchor(&ctx.clock)
                    .to_zoned_datetime(ctx.clock.now.time_zone().clone())
                    .day();
                self.spec.monthly = MonthlyRule::Day(i64::from(day));
            }
            _ => {}
        }
    }

    /// The interval's draft changed or was committed: a whole number from 1 takes.
    pub fn interval_changed(&mut self) {
        if let Ok(n) = self.interval.text.trim().parse::<i64>() {
            if n >= 1 {
                self.spec.interval = n;
            }
        }
    }

    /// A weekday pressed: on or off, kept in week order.
    pub fn toggle_day(&mut self, d: WeekdayCode) {
        if let Some(i) = self.spec.weekdays.iter().position(|x| *x == d) {
            self.spec.weekdays.remove(i);
        } else {
            self.spec.weekdays.push(d);
            self.spec.weekdays.sort();
        }
    }

    /// The weekday buttons: id, words ("MO" on, "mo" off), the day.
    pub fn days(&self) -> Vec<(String, String, WeekdayCode)> {
        WEEKDAYS
            .iter()
            .map(|d| {
                let code = d.code();
                let on = self.spec.weekdays.contains(d);
                (
                    format!("repeat-custom-day-{}", code.to_lowercase()),
                    if on {
                        code.to_string()
                    } else {
                        code.to_lowercase()
                    },
                    *d,
                )
            })
            .collect()
    }

    /// Save: the custom rule, anchored.
    pub fn save(&mut self, ctx: &Ctx, out: &mut Out) {
        self.interval_changed();
        let rule = rule_from_spec(&self.spec, self.anchor(&ctx.clock));
        self.set(Some(rule), ctx, out);
    }

    /// An occurrence was dropped on `day`: ask whether it moves alone or with the series.
    pub fn ask_move(&mut self, day: String) {
        self.moving = Some(day);
    }

    /// The answer: this one, or all occurrences.
    pub fn answer_move(&mut self, scope: MoveScope, ctx: &Ctx, out: &mut Out) {
        let Some(day) = self.moving.take() else {
            return;
        };
        let intent = RepeatIntent::MoveOccurrence {
            task_id: self.task_id.clone(),
            day,
            scope,
        };
        self.say(intent, ctx, out);
    }

    /// The cycle history's lines ("Yesterday · Done by you · 25m"), newest first.
    pub fn history_lines(&self, ctx: &Ctx) -> Vec<String> {
        let (now, tz) = (ctx.clock.now.timestamp(), ctx.clock.now.time_zone().clone());
        self.history
            .iter()
            .map(|c| {
                let line = cycle_line(c, ctx.user(), |_| None, now, &tz);
                let mut text = format!("{} · {}", line.day, line.what);
                if let Some(m) = line.mine {
                    text = format!("{text} · {m}");
                }
                text
            })
            .collect()
    }
}

/// The preset buttons: id and words.
pub fn presets() -> Vec<(String, &'static str, RecurrencePreset)> {
    RecurrencePreset::ALL
        .into_iter()
        .zip(PRESET_IDS)
        .map(|(p, id)| (format!("repeat-preset-{id}"), p.label(), p))
        .collect()
}
