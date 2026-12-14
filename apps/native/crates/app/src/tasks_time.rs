//! Time in the app (NT-56; `task-time-entries.tsx`, `time-report-sheet.tsx`): the detail pane's
//! Tracked row opens the task's timer and your entries; a project's view header opens its time
//! report. Each intent runs its time command on the stores' thread (`run_intent`).
//!
//! The traps this file exists for:
//!   - **Entries and the report are read on demand**, when they open and after each change made
//!     there; never kept in the store.
//!   - **The timer lives on the server** (`timer_cmds`): it's read when the Tracked row opens and
//!     once a minute while the app runs, which also keeps a clock running here alive for the web.
//!   - **This device's id lasts across restarts** (`device_id`), or its own running timer would
//!     read as another device's after a restart and its time would never be saved here. Without a
//!     data folder (no HOME) it lasts for the process only, and so does the timer book: a timer
//!     left running across such a restart is never saved here.
//!   - **The once-a-minute read starts when the frame mounts** (`mount_time`): a timer still
//!     running after a restart keeps its claim with the detail pane closed.
//!   - **A failed read says so** ("Couldn't load"), never an empty list that reads as no time.

use std::path::Path;
use std::rc::Rc;
use std::sync::OnceLock;
use std::time::Duration;

use futures::FutureExt as _;
use jiff::Timestamp;
use moduo_contracts::model::Task as TaskRow;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_tasks_commands::{CommandServer, TaskCommands};
use moduo_tasks_core::time_report::{range_label, report_range, ReportPeriod};
use moduo_tasks_core::upcoming::format_duration;
use moduo_tasks_store::store::{new_entry_id, Snapshot, TasksServer};
use moduo_tasks_ui::time_view::{TimeEntriesView, TimeIntent, TimeReportView};
use moduo_tasks_ui::words::clock;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, Entity, Task, WeakEntity, Window};
use moduo_ui::primitives::{open_sheet, Button, ButtonVariant, ModalHandle, Sheet, SheetSide};
use moduo_ui::space::sp;
use moduo_ui::tokens::Token;

use crate::tasks_frame::TasksFrame;
use crate::tasks_places::ask;

/// How often the timer is read again while the app runs (a running clock here says it's on).
const TIMER_EVERY: Duration = Duration::from_secs(60);
const DEVICE_FILE: &str = "focus-device-id";
/// This device's timer book (`TaskCommands::keep_timer_at`), next to its id.
pub const TIMER_BOOK_FILE: &str = "focus-timer.json";

/// The id when none can be kept: one for the whole process.
fn process_device_id() -> String {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(new_entry_id).clone()
}

/// This device's id on the Focus runs it starts: kept in the data folder, made once.
pub fn device_id(data_dir: Option<&Path>) -> String {
    let valid = |s: &str| {
        (8..=64).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    };
    let Some(dir) = data_dir else {
        return process_device_id();
    };
    let path = dir.join(DEVICE_FILE);
    if let Ok(kept) = std::fs::read_to_string(&path) {
        let kept = kept.trim();
        if valid(kept) {
            return kept.to_string();
        }
    }
    let id = new_entry_id();
    if let Err(e) = std::fs::write(&path, &id) {
        tracing::warn!("{DEVICE_FILE} not saved: {e}");
        return process_device_id();
    }
    id
}

/// One time intent, as its command: Undo for an edit or a removal comes from the commands.
/// `entries`: your entries as last read (a removal's Undo logs the entry back as it was).
pub async fn run_intent<S: TasksServer + 'static, C: CommandServer + 'static>(
    c: &TaskCommands<S, C>,
    intent: TimeIntent,
    entries: &[TaskTimeEntryRow],
) -> bool {
    match intent {
        TimeIntent::Start { task_id } => c.start_timer(&task_id).await,
        TimeIntent::Stop { task_id } => {
            c.stop_timer(&task_id).await;
            c.timer_started(&task_id).is_none()
        }
        TimeIntent::Add {
            task_id,
            seconds,
            day,
            note,
        } => c.add_time(&task_id, seconds, &day, note.as_deref()).await,
        TimeIntent::Edit {
            task_id,
            entry_id,
            seconds,
            was,
        } => {
            c.edit_entry_with_undo(&task_id, &entry_id, seconds, was)
                .await
        }
        TimeIntent::Remove {
            task_id,
            entry_id,
            seconds,
        } => match entries.iter().find(|e| e.id == entry_id) {
            Some(e) => c.remove_entry_with_undo(e).await,
            None => c.remove_time_entry(&task_id, &entry_id, seconds).await,
        },
        TimeIntent::Export { .. } | TimeIntent::Period(_) | TimeIntent::ExportPdf => false,
    }
}

type Watcher = Rc<dyn Fn(&TimeIntent)>;
/// My open run's task and when its clock began.
type Running = Option<(String, Timestamp)>;

/// The time surfaces' state, held by the frame.
pub struct TimeHost {
    frame: WeakEntity<TasksFrame>,
    /// The task whose entries are open (the Tracked row), and its view.
    open: Option<(String, Entity<TimeEntriesView>)>,
    entries: Vec<TaskTimeEntryRow>,
    report: Entity<TimeReportView>,
    report_modal: Option<ModalHandle>,
    /// The open report's project (id, name).
    report_scope: Option<(String, String)>,
    running: Running,
    watcher: Option<Watcher>,
    poll: Option<Task<()>>,
}

pub fn mount_time(frame: WeakEntity<TasksFrame>, cx: &mut App) -> Entity<TimeHost> {
    cx.new(|cx| {
        let me = cx.weak_entity();
        let report = cx.new(|_| {
            let mut v = TimeReportView::new(clock());
            v.on_intent(move |i, w, cx| send(&me, i, w, cx));
            v
        });
        let mut host = TimeHost {
            frame,
            open: None,
            entries: Vec::new(),
            report,
            report_modal: None,
            report_scope: None,
            running: None,
            watcher: None,
            poll: None,
        };
        host.keep_reading(cx);
        host
    })
}

impl TimeHost {
    /// Watch every intent as it reaches the app (tests).
    pub fn on_intent(&mut self, f: impl Fn(&TimeIntent) + 'static) {
        self.watcher = Some(Rc::new(f));
    }

    /// Your entries on the open task, as read.
    pub fn set_entries(&mut self, rows: Vec<TaskTimeEntryRow>, cx: &mut Context<Self>) {
        self.entries = rows.clone();
        if let Some((_, view)) = &self.open {
            view.update(cx, |v, cx| v.replace_entries(rows, cx));
        }
        cx.notify();
    }

    /// The open task's entries couldn't be read.
    pub fn entries_failed(&mut self, cx: &mut Context<Self>) {
        if let Some((_, view)) = &self.open {
            view.update(cx, |v, cx| v.set_failed(true, cx));
        }
        cx.notify();
    }

    /// The report couldn't be read.
    pub fn report_failed(&mut self, cx: &mut Context<Self>) {
        self.report.update(cx, |v, cx| v.set_failed(cx));
    }

    /// The report's rows, as read. Whose time a line is: you, or "A member" (the app reads no
    /// member names yet).
    pub fn set_report(&mut self, rows: Vec<TimeReportRow>, cx: &mut Context<Self>) {
        let me = self
            .frame
            .upgrade()
            .map(|f| f.read(cx).user().to_string())
            .unwrap_or_default();
        let names = rows
            .iter()
            .map(|r| {
                let who = if r.user_id == me { "You" } else { "A member" };
                (r.user_id.clone(), who.to_string())
            })
            .collect();
        self.report.update(cx, |v, cx| {
            v.set_rows(rows);
            v.set_names(names, cx);
        });
    }

    pub fn report(&self) -> &Entity<TimeReportView> {
        &self.report
    }

    fn set_running(&mut self, running: Running, cx: &mut Context<Self>) {
        // Read once a minute: the frame (and the List under it) redraws only on a change.
        if self.running == running {
            return;
        }
        self.running = running;
        if let Some((task, view)) = &self.open {
            let on = self.running.as_ref().is_some_and(|(t, _)| t == task);
            view.update(cx, |v, cx| v.set_running(on, cx));
        }
        cx.notify();
        if let Some(f) = self.frame.upgrade() {
            f.update(cx, |_, cx| cx.notify());
        }
    }

    /// Open or close the task's entries (the Tracked row).
    fn toggle(&mut self, task_id: &str, cx: &mut Context<Self>) {
        if self.open.as_ref().is_some_and(|(t, _)| t == task_id) {
            self.open = None;
            self.redraw(cx);
            return;
        }
        let me = cx.weak_entity();
        let on = self.running.as_ref().is_some_and(|(t, _)| t == task_id);
        let view = cx.new(|cx| {
            let mut v = TimeEntriesView::new(task_id.to_string(), clock());
            v.on_intent(move |i, w, cx| send(&me, i, w, cx));
            v.set_running(on, cx);
            v
        });
        self.entries.clear();
        self.open = Some((task_id.to_string(), view));
        self.reread(cx);
        self.redraw(cx);
    }

    fn redraw(&self, cx: &mut Context<Self>) {
        cx.notify();
        if let Some(f) = self.frame.upgrade() {
            f.update(cx, |_, cx| cx.notify());
        }
    }

    /// Read the open task's entries and the timer again.
    fn reread(&mut self, cx: &mut Context<Self>) {
        self.keep_reading(cx);
        let task = self.open.as_ref().map(|(t, _)| t.clone());
        let rx = ask(&self.frame, cx, move |c| {
            async move {
                c.refresh_timer().await;
                let entries = match &task {
                    Some(t) => Some(c.read_time_entries(t).await),
                    None => None,
                };
                (running_of(&c), entries)
            }
            .boxed_local()
        });
        cx.spawn(async move |me, cx| {
            if let Ok((running, entries)) = rx.await {
                me.update(cx, |h, cx| {
                    h.set_running(running, cx);
                    match entries {
                        Some(Some(rows)) => h.set_entries(rows, cx),
                        Some(None) => h.entries_failed(cx),
                        None => {}
                    }
                })
                .ok();
            }
        })
        .detach();
    }

    /// While an engine runs: read the timer now and once a minute (a restart's running timer, a
    /// run stopped elsewhere, and this device's clock saying it's on).
    fn keep_reading(&mut self, cx: &mut Context<Self>) {
        if self.poll.is_some() || crate::tasks_engine::engine(cx).is_none() {
            return;
        }
        self.poll = Some(cx.spawn(async move |me, cx| loop {
            let Ok(frame) = me.read_with(cx, |h, _| h.frame.clone()) else {
                return;
            };
            let rx = cx.update(|cx| {
                ask(&frame, cx, |c| {
                    async move {
                        c.refresh_timer().await;
                        running_of(&c)
                    }
                    .boxed_local()
                })
            });
            if let Ok(running) = rx.await {
                if me.update(cx, |h, cx| h.set_running(running, cx)).is_err() {
                    return;
                }
            }
            cx.background_executor().timer(TIMER_EVERY).await;
        }));
    }
}

fn running_of(c: &crate::tasks_ops::Commands) -> Running {
    let run = c.running_timer()?;
    let task = run.now_task_id?;
    let at = c.timer_started(&task)?;
    Some((task, at))
}

/// An intent, to its command; the entries and the timer read again after it.
fn send(host: &WeakEntity<TimeHost>, intent: TimeIntent, _: &mut Window, cx: &mut App) {
    let Some(h) = host.upgrade() else { return };
    let (watcher, frame, entries) = {
        let h = h.read(cx);
        (h.watcher.clone(), h.frame.clone(), h.entries.clone())
    };
    if let Some(f) = watcher {
        f(&intent);
    }
    match intent {
        TimeIntent::Export { csv, file_name } => {
            crate::tasks_places::save_csv(file_name, csv, cx);
            return;
        }
        TimeIntent::Period(period) => {
            let scope = h.read(cx).report_scope.clone();
            if let Some((id, _)) = scope {
                read_report(&frame, &h, &id, period, cx);
            }
            return;
        }
        // React prints the page; the native app has no print layout yet.
        TimeIntent::ExportPdf => {
            moduo_ui::primitives::toast(
                cx,
                moduo_ui::primitives::Toast::new("Couldn't open printing. Try Export CSV instead.")
                    .kind(moduo_ui::primitives::ToastKind::Error),
            );
            return;
        }
        _ => {}
    }
    let rx = ask(&frame, cx, move |c| {
        async move { run_intent(&c, intent, &entries).await }.boxed_local()
    });
    let weak = host.clone();
    cx.spawn(async move |cx| {
        if rx.await.is_ok() {
            weak.update(cx, |h, cx| h.reread(cx)).ok();
        }
    })
    .detach();
}

/// "Tracked 1h 30m" · "Track time", and running: "· running".
fn tracked_label(task: &TaskRow, running: bool) -> String {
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

/// The Tracked row, only when there is something to show: time tracked, a timer running, or the
/// entries open (⋯ → Track time opens them on a task with none).
pub fn detail_slot(frame: &Entity<TasksFrame>, task: &TaskRow, cx: &mut App) -> Option<AnyElement> {
    let host = frame.read(cx).time().clone();
    let h = host.read(cx);
    let shown = task.time_spent_seconds > 0
        || h.open.as_ref().is_some_and(|(t, _)| *t == task.id)
        || h.running.as_ref().is_some_and(|(t, _)| *t == task.id);
    shown.then(|| detail_rows(frame, task, cx))
}

/// ⋯ → Track time: opens the task's timer and entries (no-op when already open).
pub fn open_entries(frame: &Entity<TasksFrame>, task_id: &str, cx: &mut App) {
    let host = frame.read(cx).time().clone();
    if host
        .read(cx)
        .open
        .as_ref()
        .is_some_and(|(t, _)| t == task_id)
    {
        return;
    }
    host.update(cx, |h, cx| h.toggle(task_id, cx));
}

/// The detail pane's Tracked row and, open, the task's timer and entries.
pub fn detail_rows(frame: &Entity<TasksFrame>, task: &TaskRow, cx: &mut App) -> AnyElement {
    let host = frame.read(cx).time().clone();
    if host.read(cx).poll.is_none() {
        host.update(cx, |h, cx| h.keep_reading(cx));
    }
    let (open, running) = {
        let h = host.read(cx);
        let open = h
            .open
            .as_ref()
            .filter(|(t, _)| *t == task.id)
            .map(|(_, v)| v.clone());
        let running = h.running.as_ref().is_some_and(|(t, _)| *t == task.id);
        (open, running)
    };
    let id = task.id.clone();
    let h = host.downgrade();
    let row = Button::new("detail-time", tracked_label(task, running))
        .variant(ButtonVariant::Ghost)
        .on_click(move |_, cx| {
            h.update(cx, |h, cx| h.toggle(&id, cx)).ok();
        });
    div()
        .flex()
        .flex_col()
        .gap(sp(1.))
        .px(sp(2.))
        .child(div().flex().child(row))
        .children(open)
        .into_any_element()
}

/// The project a place shows (its name), when the place is one: the report's scope.
fn project_of(place: &str, snap: &Snapshot) -> Option<String> {
    snap.buckets
        .iter()
        .find(|b| b.id == place && !b.is_system)
        .map(|b| b.name.clone())
}

/// The project a place shows (its id), when the place is one: the ⋯ offers its Time report.
pub fn report_project(frame: &WeakEntity<TasksFrame>, place: &str, cx: &App) -> Option<String> {
    let f = frame.upgrade()?;
    project_of(place, &f.read(cx).snapshot()).map(|_| place.to_string())
}

/// Open the project's Time report (the ⋯'s "Time report").
pub fn open_project_report(
    frame: &WeakEntity<TasksFrame>,
    project_id: &str,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    let Some(name) = project_of(project_id, &f.read(cx).snapshot()) else {
        return;
    };
    open_report(frame, project_id, &name, window, cx);
}

/// The project's time report, this month (React's default), read on open: React's side sheet,
/// `sm:max-w-2xl` wide (`--sheet-w-lg`).
fn open_report(
    frame: &WeakEntity<TasksFrame>,
    project_id: &str,
    name: &str,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    let host = f.read(cx).time().clone();
    let view = host.read(cx).report.clone();
    host.update(cx, |h, _| {
        h.report_scope = Some((project_id.to_string(), name.to_string()))
    });
    let shown = view.clone();
    let modal = open_sheet(
        window,
        cx,
        Sheet::new("time-report-sheet", SheetSide::Right)
            .width(Token::SheetWLg)
            .content(move |_, _, _| shown.clone().into_any_element()),
    );
    host.update(cx, |h, _| h.report_modal = Some(modal));
    view.update(cx, |v, _| v.set_period_quietly(ReportPeriod::ThisMonth));
    read_report(frame, &host, project_id, ReportPeriod::ThisMonth, cx);
}

/// Reads the report's rows for a period, and says the period's days in the header.
fn read_report(
    frame: &WeakEntity<TasksFrame>,
    host: &Entity<TimeHost>,
    project_id: &str,
    period: ReportPeriod,
    cx: &mut App,
) {
    let name = host
        .read(cx)
        .report_scope
        .as_ref()
        .map(|(_, n)| n.clone())
        .unwrap_or_default();
    let now = moduo_ui::clock::now();
    let range = report_range(period, &now, 1, None, None);
    let label = range_label(&range, &now);
    host.update(cx, |h, cx| {
        h.report.update(cx, |v, _| v.set_scope(&name, &label));
        h.set_report(Vec::new(), cx);
    });
    let projects = Some(vec![project_id.to_string()]);
    let rx = ask(frame, cx, move |c| {
        async move { c.time_report(&range.from, &range.to, projects).await }.boxed_local()
    });
    let weak = host.downgrade();
    cx.spawn(async move |cx| {
        match rx.await {
            Ok(Some((rows, _cut))) => weak.update(cx, |h, cx| h.set_report(rows, cx)).ok(),
            Ok(None) => weak.update(cx, |h, cx| h.report_failed(cx)).ok(),
            Err(_) => None,
        };
    })
    .detach();
}
