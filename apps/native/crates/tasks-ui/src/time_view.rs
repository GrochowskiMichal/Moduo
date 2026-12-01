//! Time on a task and the time report (NT-41; `task-time-entries.tsx`, `time-report-sheet.tsx`): the timer's
//! Start/Stop, "Add time…" from a typed length ("1h 30m", "45m yesterday"), each entry edited in
//! place or removed; the report grouped by task or by day, rounded to 15 minutes, exported as CSV.
//!
//! The traps this file exists for:
//!   - **Entries are read on demand**, never kept in the store: the owner hands them in.
//!   - **It reports, the owner writes** (`TimeIntent`): the time commands and their Undo.

use std::rc::Rc;

use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_tasks_core::time_report::{
    entry_line, parse_minutes, parse_time_entry, report_csv, shape_time_report, ReportGroupBy,
};
use moduo_tasks_core::upcoming::format_duration;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, SharedString, Subscription, Window};
use moduo_ui::primitives::{Button, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::words::Clock;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TimeIntent {
    Start {
        task_id: String,
    },
    Stop {
        task_id: String,
    },
    Add {
        task_id: String,
        seconds: i64,
        day: String,
        note: Option<String>,
    },
    /// `was`: the entry's length before (Undo puts it back).
    Edit {
        task_id: String,
        entry_id: String,
        seconds: i64,
        was: i64,
    },
    Remove {
        task_id: String,
        entry_id: String,
        seconds: i64,
    },
    Export {
        csv: String,
        file_name: String,
    },
}

pub type OnTimeIntent = Rc<dyn Fn(TimeIntent, &mut Window, &mut App)>;

type Field = (Entity<TextField>, Subscription);

fn say(on: &Option<OnTimeIntent>, intent: TimeIntent, window: &mut Window, cx: &mut App) {
    if let Some(f) = on.clone() {
        window.defer(cx, move |w, cx| f(intent, w, cx));
    }
}

/// A read that failed, said in place (`id` finds it).
fn failed_line(id: &'static str, text: &'static str, cx: &App) -> impl IntoElement {
    findable(div().id(id).aria_label(SharedString::from(text)))
        .text_color(theme::color(cx, Token::Destructive))
        .child(text)
}

/// A task's time: the timer and its entries.
pub struct TimeEntriesView {
    task_id: String,
    clock: Clock,
    entries: Vec<TaskTimeEntryRow>,
    /// The last read of the entries failed: said in place of the list.
    failed: bool,
    running: bool,
    on_intent: Option<OnTimeIntent>,
    add: Option<Field>,
    editing: Option<(String, Field)>,
}

impl TimeEntriesView {
    pub fn new(task_id: String, clock: Clock) -> Self {
        Self {
            task_id,
            clock,
            entries: Vec::new(),
            failed: false,
            running: false,
            on_intent: None,
            add: None,
            editing: None,
        }
    }

    pub fn set_entries(&mut self, entries: Vec<TaskTimeEntryRow>) {
        self.entries = entries;
    }

    /// New entries read on demand, redrawn.
    pub fn replace_entries(&mut self, entries: Vec<TaskTimeEntryRow>, cx: &mut Context<Self>) {
        self.entries = entries;
        self.failed = false;
        cx.notify();
    }

    /// The entries couldn't be read: "Couldn't load your entries" until a read works.
    pub fn set_failed(&mut self, failed: bool, cx: &mut Context<Self>) {
        self.failed = failed;
        cx.notify();
    }

    pub fn set_running(&mut self, running: bool, cx: &mut Context<Self>) {
        self.running = running;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(TimeIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    fn ensure_add(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<TextField> {
        if let Some((f, _)) = &self.add {
            return f.clone();
        }
        let field =
            cx.new(|cx| TextField::single_line("time-add", window, cx).placeholder("Add time…"));
        let sub = cx.subscribe_in(&field, window, |v, f, e: &TextFieldEvent, w, cx| {
            if let TextFieldEvent::Commit(text) = e {
                if let Some(p) = parse_time_entry(text, &v.clock.now) {
                    let intent = TimeIntent::Add {
                        task_id: v.task_id.clone(),
                        seconds: p.minutes * 60,
                        day: p.day,
                        note: p.note,
                    };
                    say(&v.on_intent, intent, w, cx);
                    f.update(cx, |f, cx| f.set_value("", w, cx));
                }
            }
        });
        self.add = Some((field.clone(), sub));
        field
    }

    fn start_edit(&mut self, entry_id: String, window: &mut Window, cx: &mut Context<Self>) {
        let Some(e) = self.entries.iter().find(|e| e.id == entry_id).cloned() else {
            return;
        };
        let was = e.seconds.round() as i64;
        let length = format_duration((was + 59) / 60);
        let field = cx.new(|cx| {
            let mut f = TextField::single_line(
                SharedString::from(format!("time-entry-{entry_id}-field")),
                window,
                cx,
            );
            f.set_value(length, window, cx);
            f
        });
        let id = entry_id.clone();
        let sub = cx.subscribe_in(
            &field,
            window,
            move |v, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(text) => {
                    v.editing = None;
                    if let Some(minutes) = parse_minutes(text) {
                        let intent = TimeIntent::Edit {
                            task_id: v.task_id.clone(),
                            entry_id: id.clone(),
                            seconds: minutes * 60,
                            was,
                        };
                        say(&v.on_intent, intent, w, cx);
                    }
                    cx.notify();
                }
                TextFieldEvent::Cancel => {
                    v.editing = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        let handle = field.read(cx).focus_handle(cx);
        window.defer(cx, move |w, cx| handle.focus(w, cx));
        self.editing = Some((entry_id, (field, sub)));
        cx.notify();
    }
}

impl Render for TimeEntriesView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let add = self.ensure_add(window, cx);
        let me = cx.entity().downgrade();
        let (task, running) = (self.task_id.clone(), self.running);
        let timer = if running {
            let m = me.clone();
            Button::new("time-stop", "Stop").on_click(move |w, cx| {
                let task_id = task.clone();
                m.update(cx, |v, cx| {
                    say(&v.on_intent, TimeIntent::Stop { task_id }, w, cx)
                })
                .ok();
            })
        } else {
            let m = me.clone();
            Button::new("time-start", "Start").on_click(move |w, cx| {
                let task_id = task.clone();
                m.update(cx, |v, cx| {
                    say(&v.on_intent, TimeIntent::Start { task_id }, w, cx)
                })
                .ok();
            })
        };
        let mut list = div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(div().text_color(muted).child("Your entries"));
        if self.failed {
            list = list.child(failed_line(
                "time-entries-failed",
                "Couldn't load your entries",
                cx,
            ));
        }
        for e in self.entries.clone() {
            if let Some((_, (field, _))) = self.editing.as_ref().filter(|(id, _)| *id == e.id) {
                list = list.child(field.clone());
                continue;
            }
            let line = entry_line(&e, &self.clock.now);
            let text = format!("{} · {} · {}", line.day, line.length, line.label);
            let mut row = findable(
                div()
                    .id(SharedString::from(format!("time-entry-{}", e.id)))
                    .aria_label(SharedString::from(text.clone())),
            )
            .flex()
            .items_center()
            .gap(sp(2.))
            .child(div().flex_1().text_color(fg).child(text));
            if line.editable {
                let (a, b, m1, m2) = (e.id.clone(), e.id.clone(), me.clone(), me.clone());
                let secs = e.seconds.round() as i64;
                let task_id = self.task_id.clone();
                row = row
                    .child(
                        Button::new(
                            SharedString::from(format!("time-entry-{}-edit", e.id)),
                            "Edit the entry",
                        )
                        .on_click(move |w, cx| {
                            let id = a.clone();
                            m1.update(cx, |v, cx| v.start_edit(id, w, cx)).ok();
                        }),
                    )
                    .child(
                        Button::new(
                            SharedString::from(format!("time-entry-{}-remove", e.id)),
                            "Remove the entry",
                        )
                        .on_click(move |w, cx| {
                            let intent = TimeIntent::Remove {
                                task_id: task_id.clone(),
                                entry_id: b.clone(),
                                seconds: secs,
                            };
                            m2.update(cx, |v, cx| say(&v.on_intent, intent, w, cx)).ok();
                        }),
                    );
            }
            list = list.child(row);
        }
        div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(2.))
            .child(
                div()
                    .flex()
                    .gap(sp(2.))
                    .child(timer)
                    .child(div().flex_1().child(add)),
            )
            .child(list)
    }
}

/// The time report.
pub struct TimeReportView {
    clock: Clock,
    rows: Vec<TimeReportRow>,
    /// The last read failed: said in place of the lines.
    failed: bool,
    /// Members' names by id (a teammate's row says who, never an id).
    names: std::collections::HashMap<String, String>,
    group: ReportGroupBy,
    round: bool,
    on_intent: Option<OnTimeIntent>,
}

impl TimeReportView {
    pub fn new(clock: Clock) -> Self {
        Self {
            clock,
            rows: Vec::new(),
            failed: false,
            names: Default::default(),
            group: ReportGroupBy::Task,
            round: false,
            on_intent: None,
        }
    }

    pub fn set_rows(&mut self, rows: Vec<TimeReportRow>) {
        self.rows = rows;
        self.failed = false;
    }

    /// The report couldn't be read (React's "Couldn't load the report").
    pub fn set_failed(&mut self, cx: &mut Context<Self>) {
        self.rows.clear();
        self.failed = true;
        cx.notify();
    }

    /// Members' names by id, for whose time a line is.
    pub fn set_names(
        &mut self,
        names: std::collections::HashMap<String, String>,
        cx: &mut Context<Self>,
    ) {
        self.names = names;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(TimeIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }
}

impl Render for TimeReportView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let names = self.names.clone();
        let report = shape_time_report(&self.rows, self.group, self.round, &|id: &str| {
            names
                .get(id)
                .cloned()
                .unwrap_or_else(|| "Former member".to_string())
        });
        let total = format_duration(report.total_seconds / 60);
        let me = cx.entity().downgrade();
        let (m1, m2, m3, m4) = (me.clone(), me.clone(), me.clone(), me);
        let csv = report_csv(&report, self.group);
        let _ = &self.clock;
        let mut body = div().flex().flex_col().gap(sp(2.));
        if self.failed {
            body = body.child(failed_line(
                "time-report-failed",
                "Couldn't load the report",
                cx,
            ));
        } else if report.sections.is_empty() {
            body = body.child(div().text_color(muted).child("No tracked time"));
        }
        for s in &report.sections {
            let mut sec = findable(
                div()
                    .id(SharedString::from(format!("time-report-section-{}", s.key)))
                    .aria_label(SharedString::from(s.label.clone())),
            )
            .flex()
            .flex_col()
            .child(
                div()
                    .flex()
                    .child(div().flex_1().text_color(fg).child(s.label.clone()))
                    .child(
                        div()
                            .text_color(muted)
                            .child(format_duration(s.seconds / 60)),
                    ),
            );
            for l in &s.lines {
                sec = sec.child(
                    div()
                        .flex()
                        .gap(sp(2.))
                        .child(div().flex_1().text_color(fg).child(l.title.clone()))
                        .child(
                            div()
                                .text_color(muted)
                                .child(format_duration(l.seconds / 60)),
                        ),
                );
            }
            body = body.child(sec);
        }
        div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .p(sp(4.))
            .child(div().text_color(fg).child("Time report"))
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(sp(2.))
                    .child(Button::new("time-report-group-task", "By task").on_click(
                        move |_, cx| {
                            m1.update(cx, |v, cx| {
                                v.group = ReportGroupBy::Task;
                                cx.notify();
                            })
                            .ok();
                        },
                    ))
                    .child(
                        Button::new("time-report-group-day", "By day").on_click(move |_, cx| {
                            m2.update(cx, |v, cx| {
                                v.group = ReportGroupBy::Day;
                                cx.notify();
                            })
                            .ok();
                        }),
                    )
                    .child(
                        Button::new("time-report-round", "Round to 15 minutes").on_click(
                            move |_, cx| {
                                m3.update(cx, |v, cx| {
                                    v.round = !v.round;
                                    cx.notify();
                                })
                                .ok();
                            },
                        ),
                    )
                    .child(Button::new("time-report-export", "Export CSV").on_click(
                        move |w, cx| {
                            let intent = TimeIntent::Export {
                                csv: csv.clone(),
                                file_name: "time-report.csv".into(),
                            };
                            m4.update(cx, |v, cx| say(&v.on_intent, intent, w, cx)).ok();
                        },
                    )),
            )
            .child(body)
            .child(
                div()
                    .flex()
                    .child(div().flex_1().text_color(fg).child("Total"))
                    .child(
                        findable(
                            div()
                                .id("time-report-total")
                                .aria_label(SharedString::from(total.clone())),
                        )
                        .text_color(fg)
                        .child(total),
                    ),
            )
    }
}
