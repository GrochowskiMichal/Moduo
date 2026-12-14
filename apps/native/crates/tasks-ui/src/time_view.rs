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
    ReportPeriod, REPORT_PERIODS,
};
use moduo_tasks_core::upcoming::format_duration;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, SharedString, Subscription, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, SegmentedControl, SegmentedSize, Select, SelectSize, Switch,
    SwitchSize, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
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
    /// The report's period changed: the owner reads its rows again.
    Period(ReportPeriod),
    /// Export PDF (React prints the page).
    ExportPdf,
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
        let mut list = div().flex().flex_col().gap(sp(1.)).child(
            div()
                .text_color(muted)
                .child(text::Text::new("Your entries")),
        );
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

/// The time report (`time-report-sheet.tsx`): what the sheet holds, header to footer.
pub struct TimeReportView {
    clock: Clock,
    rows: Vec<TimeReportRow>,
    /// The last read failed: said in place of the lines.
    failed: bool,
    /// Members' names by id (a teammate's row says who, never an id).
    names: std::collections::HashMap<String, String>,
    group: ReportGroupBy,
    round: bool,
    period: ReportPeriod,
    /// The project's name and the period's days ("Oct 1 – Oct 31"), for the header.
    scope: (String, String),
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
            period: ReportPeriod::ThisMonth,
            scope: (String::new(), String::new()),
            on_intent: None,
        }
    }

    pub fn set_rows(&mut self, rows: Vec<TimeReportRow>) {
        self.rows = rows;
        self.failed = false;
    }

    /// The header's "<project> · <days>".
    pub fn set_scope(&mut self, name: &str, range: &str) {
        self.scope = (name.to_string(), range.to_string());
    }

    /// The period shown, without asking the owner (it is reading it already).
    pub fn set_period_quietly(&mut self, period: ReportPeriod) {
        self.period = period;
    }

    pub fn period(&self) -> ReportPeriod {
        self.period
    }

    /// A period picked: shown at once, and the owner reads its rows (`TimeIntent::Period`).
    pub fn pick_period(&mut self, period: ReportPeriod, cx: &mut Context<Self>) {
        self.period = period;
        if let (Some(f), Some(window)) = (self.on_intent.clone(), cx.active_window()) {
            cx.defer(move |cx| {
                window
                    .update(cx, |_, w, cx| f(TimeIntent::Period(period), w, cx))
                    .ok();
            });
        }
        cx.notify();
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

/// A line of text at the sheet's sizes.
fn line(size: Token, weight: Token, family: Family, cx: &App) -> moduo_ui::gpui::Div {
    text::font(div(), family, size, weight, cx)
}

impl Render for TimeReportView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let hairline = theme::color(cx, Token::Hairline);
        let names = self.names.clone();
        let report = shape_time_report(&self.rows, self.group, self.round, &|id: &str| {
            names
                .get(id)
                .cloned()
                .unwrap_or_else(|| "Former member".to_string())
        });
        let total = format_duration(report.total_seconds / 60);
        let me = cx.entity().downgrade();
        let csv = report_csv(&report, self.group);
        let _ = &self.clock;
        let sm = |w: Token| line(Token::TextSm, w, Family::Sans, cx);
        let regular = Token::FontWeightRegular;

        // SheetHeader: p-4, gap-1.5, the hairline under it.
        let (name, range) = &self.scope;
        let description = format!("{name} · {range}");
        let header = div()
            .flex()
            .flex_col()
            .gap(sp(1.5))
            .p(sp(4.))
            .border_b_1()
            .border_color(hairline)
            .child(
                findable(div().id("time-report-title").aria_label("Time report")).child(
                    line(Token::TextLg, regular, Family::Display, cx)
                        .line_height(text::snug_line(Token::TextLg, cx))
                        .text_color(fg)
                        .child(text::Text::new("Time report")),
                ),
            )
            .child(
                findable(
                    div()
                        .id("time-report-description")
                        .aria_label(SharedString::from(description.clone())),
                )
                .child(sm(regular).text_color(muted).child(description)),
            );

        // The toolbar: period · By task | By day · Round to 15 min.
        let mut period = Select::new("time-report-period", self.period.as_str())
            .size(SelectSize::Sm)
            .full_width();
        for p in REPORT_PERIODS {
            period = period.option(p.as_str(), p.label());
        }
        let m = me.clone();
        let period = period.on_change(move |v, _, cx| {
            if let Some(p) = REPORT_PERIODS.into_iter().find(|p| p.as_str() == v) {
                m.update(cx, |r, cx| r.pick_period(p, cx)).ok();
            }
        });
        let m = me.clone();
        let group = SegmentedControl::new(
            "time-report-group",
            match self.group {
                ReportGroupBy::Task => "task",
                ReportGroupBy::Day => "day",
            },
        )
        .size(SegmentedSize::Sm)
        .item("task", "By task")
        .item("day", "By day")
        .on_change(move |v, _, cx| {
            let g = if v == "day" {
                ReportGroupBy::Day
            } else {
                ReportGroupBy::Task
            };
            m.update(cx, |r, cx| {
                r.group = g;
                cx.notify();
            })
            .ok();
        });
        let (m1, m2) = (me.clone(), me.clone());
        let flip = move |cx: &mut App| {
            m1.update(cx, |r, cx| {
                r.round = !r.round;
                cx.notify();
            })
            .ok();
        };
        let round = findable(div().id("time-report-round").aria_label("Round to 15 min"))
            .flex()
            .items_center()
            .gap(sp(2.))
            .cursor_pointer()
            .on_click(move |_, _, cx| flip(cx))
            .child(
                Switch::new("time-report-round-switch", self.round)
                    .size(SwitchSize::Default)
                    .on_change(move |_, _, cx| {
                        m2.update(cx, |r, cx| {
                            r.round = !r.round;
                            cx.notify();
                        })
                        .ok();
                    }),
            )
            .child(
                // `Label`'s `font-normal`.
                sm(regular)
                    .text_color(muted)
                    .child(text::Text::new("Round to 15 min")),
            );
        let toolbar = div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(sp(2.))
            .px(sp(4.))
            .py(sp(3.))
            .border_b_1()
            .border_color(hairline)
            .child(div().w(sp(40.)).child(period))
            .child(group)
            .child(round);

        // The lines (ReportBody).
        let mut body = div().flex().flex_col().gap(sp(4.));
        if self.failed {
            body = body.child(failed_line(
                "time-report-failed",
                "Couldn't load the report",
                cx,
            ));
        } else if report.sections.is_empty() {
            body = body.child(
                sm(regular)
                    .text_color(muted)
                    .child(text::Text::new("No tracked time")),
            );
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
                    .items_baseline()
                    .justify_between()
                    .gap(sp(3.))
                    .pb(sp(1.))
                    .border_b_1()
                    .border_color(hairline)
                    .child(
                        line(Token::TextSm, Token::FontWeightMedium, Family::Display, cx)
                            .min_w_0()
                            .text_color(fg)
                            .child(s.label.clone()),
                    )
                    .child(
                        sm(regular)
                            .flex_none()
                            .text_color(muted)
                            .child(format_duration(s.seconds / 60)),
                    ),
            );
            for l in &s.lines {
                let mut title = div().min_w_0().flex_1().child(
                    div()
                        .flex()
                        .child(div().text_color(fg).child(l.title.clone()))
                        .children(
                            l.person
                                .clone()
                                .map(|p| div().text_color(muted).child(format!(" · {p}"))),
                        ),
                );
                if !l.notes.is_empty() {
                    title = title.child(
                        line(Token::TextXs, regular, Family::Sans, cx)
                            .text_color(muted)
                            .child(l.notes.join(" · ")),
                    );
                }
                sec = sec.child(
                    sm(regular)
                        .flex()
                        .items_start()
                        .gap(sp(3.))
                        .py(sp(1.5))
                        .child(title)
                        .child(
                            div()
                                .flex_none()
                                .text_color(fg)
                                .child(format_duration(l.seconds / 60)),
                        ),
                );
            }
            body = body.child(sec);
        }
        let body = div()
            .id("time-report-body")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .px(sp(4.))
            .py(sp(3.))
            .child(body)
            // The total, findable as a length (the footer says it in words).
            .child(
                findable(
                    div()
                        .id("time-report-total")
                        .aria_label(SharedString::from(total.clone())),
                )
                .size_0()
                .overflow_hidden(),
            );

        // The footer: Total · Export CSV (ghost) · Export PDF.
        let footer_total = format!("Total {total}");
        let m = me.clone();
        let m2 = me;
        let has_lines = !report.sections.is_empty();
        let footer = div()
            .flex()
            .items_center()
            .justify_between()
            .gap(sp(2.))
            .px(sp(4.))
            .py(sp(3.))
            .border_t_1()
            .border_color(hairline)
            .child(
                findable(
                    div()
                        .id("time-report-footer-total")
                        .aria_label(SharedString::from(footer_total.clone())),
                )
                .child(sm(regular).text_color(fg).child(footer_total)),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(sp(1.5))
                    .child(
                        Button::new("time-report-export", "Export CSV")
                            .size(ButtonSize::Sm)
                            .variant(ButtonVariant::Ghost)
                            .leading(IconName::Download)
                            .on_click(move |w, cx| {
                                let intent = TimeIntent::Export {
                                    csv: csv.clone(),
                                    file_name: "time-report.csv".into(),
                                };
                                m.update(cx, |v, cx| say(&v.on_intent, intent, w, cx)).ok();
                            }),
                    )
                    .child(
                        Button::new("time-report-export-pdf", "Export PDF")
                            .size(ButtonSize::Sm)
                            .leading(IconName::FileText)
                            .disabled(!has_lines)
                            .on_click(move |w, cx| {
                                m2.update(cx, |v, cx| {
                                    say(&v.on_intent, TimeIntent::ExportPdf, w, cx)
                                })
                                .ok();
                            }),
                    ),
            );
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(header)
            .child(toolbar)
            .child(body)
            .child(footer)
    }
}
