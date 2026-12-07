//! Time (NT-41, NT-56; `task-time-entries.tsx`, `time-report-sheet.tsx`; old `time_view.rs`, app
//! `tasks_time.rs`): the detail pane's Tracked row opens the task's timer and your entries (Start /
//! Stop, "Add time…" from a typed length such as "1h 30m" or "45m yesterday", each entry edited in
//! place or removed); a project's ⋯ opens its time report (`report.rs`).
//!
//! The traps:
//!   - **Entries and the report are read on demand**, never kept in the store: opening pushes
//!     `TimeIntent::Read` / `TimeIntent::Period`; answers arrive as `Reply::TimeEntries`,
//!     `Reply::TimeRunning`, `Reply::TimeReport` (the app reads again after each time write, and
//!     the timer once a minute).
//!   - **It reports, the app writes** (`TimeIntent`): the time commands and their Undo.
//!   - **The timer's ticking display reads `ctx.clock`** (the app moves the clock); the run's start
//!     is kept here (`running`).
//!   - **A failed read says so** ("Couldn't load"), never an empty list that reads as no time.

pub mod report;

use std::collections::HashMap;

use jiff::Timestamp;
use moduo_contracts::model::Task;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_tasks_core::time_report::{
    entry_line, parse_minutes, parse_time_entry, ReportGroupBy, ReportPeriod,
};
use moduo_ui::rune::{self, El, TextEdit};

use crate::host::TasksHost;
use crate::intent::{TasksIntent, TimeIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi};
use crate::words::format_duration;

pub use report::ReportState;

/// The entries' words.
pub const ADD_PLACEHOLDER: &str = "Add time…";
pub const YOUR_ENTRIES: &str = "Your entries";
pub const ENTRIES_FAILED: &str = "Couldn't load your entries";
/// The element key of "Add time…".
pub const ADD_KEY: &str = "time/add";

/// The element key of an entry's edit field.
pub fn entry_field_key(entry_id: &str) -> String {
    format!("time/entry/{entry_id}/field")
}

/// "Tracked 1h 30m" · "Track time", and running: "· running".
pub fn tracked_label(task: &Task, running: bool) -> String {
    let spent = task.time_spent_seconds;
    let mut out = if spent > 0 {
        format!("Tracked {}", format_duration((spent + 30) / 60))
    } else {
        "Track time".to_string()
    };
    if running {
        out.push_str(" · running");
    }
    out
}

/// One of your entries as its row reads.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EntryRow {
    pub id: String,
    /// "Yesterday · 30m · Logged".
    pub text: String,
    /// Logged and Focus entries can be edited and removed.
    pub editable: bool,
}

/// An entry being edited in place.
#[derive(Clone, Default)]
pub struct EntryEdit {
    pub entry_id: String,
    pub field: TextEdit,
    /// Its length before, in seconds (Undo puts it back).
    pub was: i64,
}

/// The time surfaces' state (the old `TimeEntriesView`, `TimeReportView` and the app's
/// `TimeHost`).
#[derive(Clone, Default)]
pub struct TimeState {
    /// The task whose entries are open (the Tracked row).
    pub open: Option<String>,
    /// Your entries on the open task, as read.
    pub entries: Vec<TaskTimeEntryRow>,
    /// The last read of the entries failed.
    pub entries_failed: bool,
    /// My open run's task and when its clock began.
    pub running: Option<(String, Timestamp)>,
    /// "Add time…".
    pub add: TextEdit,
    pub editing: Option<EntryEdit>,
    /// The open time report.
    pub report: Option<ReportState>,
}

impl TimeState {
    /// Whether the timer runs on this task.
    pub fn is_running(&self, task_id: &str) -> bool {
        self.running.as_ref().is_some_and(|(t, _)| t == task_id)
    }

    /// How long the timer has run on this task, in seconds, on the clock (the ticking display).
    pub fn running_seconds(&self, task_id: &str, ctx: &Ctx) -> Option<i64> {
        let (t, at) = self.running.as_ref()?;
        (t == task_id).then(|| {
            ctx.clock
                .now
                .timestamp()
                .duration_since(*at)
                .as_secs()
                .max(0)
        })
    }

    /// The Tracked row shows only when there is something to show: time tracked, a timer
    /// running, or the entries open (⋯ → Track time opens them on a task with none).
    pub fn shows_tracked(&self, task: &Task) -> bool {
        task.time_spent_seconds > 0
            || self.open.as_deref() == Some(task.id.as_str())
            || self.is_running(&task.id)
    }

    /// The Tracked row: open or close the task's entries (opening reads them and the timer).
    pub fn toggle_entries(&mut self, task_id: &str, out: &mut Out) {
        if self.open.as_deref() == Some(task_id) {
            self.open = None;
            self.editing = None;
            return;
        }
        self.open = Some(task_id.into());
        self.entries.clear();
        self.entries_failed = false;
        self.editing = None;
        self.add = TextEdit::default();
        out.push(TasksIntent::Time(TimeIntent::Read {
            task_id: Some(task_id.into()),
        }));
    }

    /// ⋯ → Track time: opens the task's timer and entries (no-op when already open).
    pub fn open_entries(&mut self, task_id: &str, out: &mut Out) {
        if self.open.as_deref() != Some(task_id) {
            self.toggle_entries(task_id, out);
        }
    }

    /// The open task's entries as read; None: the read failed. A reply for another task is late.
    pub fn set_entries(&mut self, task_id: &str, entries: Option<Vec<TaskTimeEntryRow>>) {
        if self.open.as_deref() != Some(task_id) {
            return;
        }
        match entries {
            Some(rows) => {
                self.entries = rows;
                self.entries_failed = false;
            }
            None => self.entries_failed = true,
        }
    }

    /// The timer as read: my open run's task and when it began.
    pub fn set_running(&mut self, running: Option<(String, Timestamp)>) {
        self.running = running;
    }

    fn say(&self, intent: TimeIntent, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            out.push(TasksIntent::Time(intent));
        }
    }

    /// Start on the open task.
    pub fn start(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some(task_id) = self.open.clone() {
            self.say(TimeIntent::Start { task_id }, ctx, out);
        }
    }

    /// Stop on the open task.
    pub fn stop(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some(task_id) = self.open.clone() {
            self.say(TimeIntent::Stop { task_id }, ctx, out);
        }
    }

    /// ⏎ in "Add time…": a typed length (and day, and note) becomes an entry; the field empties.
    /// Words that aren't a length stay for fixing.
    pub fn commit_add(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(task_id) = self.open.clone() else {
            return;
        };
        let Some(p) = parse_time_entry(&self.add.text, &ctx.clock.now) else {
            return;
        };
        self.say(
            TimeIntent::Add {
                task_id,
                seconds: p.minutes * 60,
                day: p.day,
                note: p.note,
            },
            ctx,
            out,
        );
        self.add = TextEdit::default();
    }

    /// "Edit the entry": its length in a field that takes the keyboard.
    pub fn start_edit(&mut self, entry_id: &str, out: &mut Out) {
        let Some(e) = self.entries.iter().find(|e| e.id == entry_id) else {
            return;
        };
        let was = e.seconds.round() as i64;
        self.editing = Some(EntryEdit {
            entry_id: entry_id.into(),
            field: TextEdit::new(format_duration((was + 59) / 60)),
            was,
        });
        out.focus(entry_field_key(entry_id));
    }

    /// ⏎ in an entry's field: the new length, when it reads as one.
    pub fn commit_edit(&mut self, ctx: &Ctx, out: &mut Out) {
        let (Some(edit), Some(task_id)) = (self.editing.take(), self.open.clone()) else {
            return;
        };
        if let Some(minutes) = parse_minutes(&edit.field.text) {
            self.say(
                TimeIntent::Edit {
                    task_id,
                    entry_id: edit.entry_id,
                    seconds: minutes * 60,
                    was: edit.was,
                },
                ctx,
                out,
            );
        }
    }

    /// Esc in an entry's field.
    pub fn cancel_edit(&mut self) {
        self.editing = None;
    }

    /// "Remove the entry".
    pub fn remove(&mut self, entry_id: &str, ctx: &Ctx, out: &mut Out) {
        let (Some(task_id), Some(e)) = (
            self.open.clone(),
            self.entries.iter().find(|e| e.id == entry_id),
        ) else {
            return;
        };
        let seconds = e.seconds.round() as i64;
        self.say(
            TimeIntent::Remove {
                task_id,
                entry_id: entry_id.into(),
                seconds,
            },
            ctx,
            out,
        );
    }

    /// Your entries as their rows read.
    pub fn entry_rows(&self, ctx: &Ctx) -> Vec<EntryRow> {
        self.entries
            .iter()
            .map(|e| {
                let line = entry_line(e, &ctx.clock.now);
                EntryRow {
                    id: e.id.clone(),
                    text: format!("{} · {} · {}", line.day, line.length, line.label),
                    editable: line.editable,
                }
            })
            .collect()
    }

    // ── the report ──

    /// A project's ⋯ → Time report: this month (React's default), read on open. Nothing for a
    /// place that isn't a project.
    pub fn open_report(&mut self, project_id: &str, ctx: &Ctx, out: &mut Out) {
        let Some(name) = ctx
            .snapshot
            .buckets
            .iter()
            .find(|b| b.id == project_id && !b.is_system)
            .map(|b| b.name.clone())
        else {
            return;
        };
        let period = ReportPeriod::ThisMonth;
        self.report = Some(ReportState::new(project_id, &name, period, &ctx.clock));
        out.push(TasksIntent::Time(TimeIntent::Period(period)));
    }

    /// The sheet's ✕, Esc or a click outside.
    pub fn close_report(&mut self) {
        self.report = None;
    }

    /// A period picked: shown at once, and the app reads its rows (`TimeIntent::Period`).
    pub fn pick_period(&mut self, period: ReportPeriod, ctx: &Ctx, out: &mut Out) {
        let Some(r) = self.report.as_mut() else {
            return;
        };
        r.period = period;
        r.range = report::period_range(period, &ctx.clock);
        r.rows.clear();
        r.failed = false;
        out.push(TasksIntent::Time(TimeIntent::Period(period)));
    }

    /// The report's rows as read (None: the read failed). Whose time a line is: you, a member by
    /// name, or "A member".
    pub fn set_report(&mut self, rows: Option<Vec<TimeReportRow>>, ctx: &Ctx) {
        let Some(r) = self.report.as_mut() else {
            return;
        };
        let Some(rows) = rows else {
            r.rows.clear();
            r.failed = true;
            return;
        };
        let me = ctx.user().unwrap_or_default();
        r.names = rows
            .iter()
            .map(|row| {
                let who = if row.user_id == me {
                    "You".to_string()
                } else {
                    ctx.people
                        .get(&row.user_id)
                        .cloned()
                        .unwrap_or_else(|| "A member".into())
                };
                (row.user_id.clone(), who)
            })
            .collect::<HashMap<_, _>>();
        r.rows = rows;
        r.failed = false;
    }

    /// By task · By day.
    pub fn set_group(&mut self, group: ReportGroupBy) {
        if let Some(r) = self.report.as_mut() {
            r.group = group;
        }
    }

    /// "Round to 15 min" (the switch or its label).
    pub fn toggle_round(&mut self) {
        if let Some(r) = self.report.as_mut() {
            r.round = !r.round;
        }
    }

    /// Export CSV: the lines as shown, saved by the app.
    pub fn export_csv(&mut self, out: &mut Out) {
        if let Some(r) = self.report.as_ref() {
            out.push(TasksIntent::Time(TimeIntent::Export {
                csv: r.csv(),
                file_name: report::CSV_FILE.into(),
            }));
        }
    }

    /// Export PDF (React prints the page; the app says it can't yet).
    pub fn export_pdf(&mut self, out: &mut Out) {
        if self.report.as_ref().is_some_and(ReportState::has_lines) {
            out.push(TasksIntent::Time(TimeIntent::ExportPdf));
        }
    }
}

impl Surface for TimeState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        // A task that went: its entries close.
        if self
            .open
            .as_deref()
            .is_some_and(|id| ctx.task(id).is_none())
        {
            self.open = None;
            self.editing = None;
        }
    }
}

// ── drawing (stubs) ──

/// The detail pane's Tracked row (`tracked_label`) and, open, the task's timer and entries.
pub fn tracked_view<S: TasksHost>(_t: &TasksUi, task: &Task) -> El {
    // TODO(rune-port): draw (app `tasks_time.rs` `detail_slot`, `detail_rows`).
    rune::text(tracked_label(task, false))
}

/// The timer's Start/Stop, "Add time…", and your entries (each editable in place).
pub fn entries_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `time_view.rs` `impl Render for TimeEntriesView`).
    rune::text(YOUR_ENTRIES)
}

/// The time report sheet: header, toolbar (period, By task · By day, Round to 15 min), the lines,
/// and the footer's Total · Export CSV · Export PDF.
pub fn report_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `time_view.rs` `impl Render for TimeReportView`; app `tasks_time.rs` `open_report`'s sheet).
    rune::text(report::TITLE)
}

/// Both time surfaces (the stub the frame names).
pub fn time_view<S: TasksHost>(t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `time_view.rs`).
    report_view::<S>(t)
}
