//! Time on the stores' thread (NT-56; `task-time-entries.tsx`, `time-report-sheet.tsx`): each
//! `TimeIntent` runs its time command, then the entries and the timer are read again; the report
//! is read for its period. The views (`moduo_tasks_ui::time`) hold what was read and draw it.
//!
//! The traps this file exists for:
//!   - **Entries and the report are read on demand**, when they open and after each change made
//!     there; never kept in the store.
//!   - **The timer lives on the server** (`timer_cmds`): it's read when a store opens and once a
//!     minute while it runs ([`keep_reading`]), which also keeps a clock running here alive for
//!     the web, and a timer still running after a restart keeps its claim.
//!   - **This device's id lasts across restarts** (`device_id`), or its own running timer would
//!     read as another device's after a restart and its time would never be saved here. Without a
//!     data folder (no HOME) it lasts for the process only, and so does the timer book.
//!   - **A failed read says so** (`Reply::TimeEntries { entries: None }`), never an empty list
//!     that reads as no time.

use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

use jiff::Timestamp;
use moduo_contracts::rows::TaskTimeEntryRow;
use moduo_tasks_commands::{CommandServer, TaskCommands};
use moduo_tasks_core::time_report::{report_range, ReportPeriod};
use moduo_tasks_store::store::{new_entry_id, TasksServer};
use moduo_tasks_ui::intent::TimeIntent;
use moduo_tasks_ui::Reply;

use crate::tasks::engine::StoreCx;
use crate::tasks::ops::Commands;

/// How often the timer is read again while a store runs (a running clock here says it's on).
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
        TimeIntent::Export { .. }
        | TimeIntent::Period(_)
        | TimeIntent::ExportPdf
        | TimeIntent::Read { .. } => false,
    }
}

/// My open run's task and when its clock began.
pub fn running_of(c: &Commands) -> Option<(String, Timestamp)> {
    let run = c.running_timer()?;
    let task = run.now_task_id?;
    let at = c.timer_started(&task)?;
    Some((task, at))
}

/// Read the timer and, with a task, its entries: answered as `TimeRunning` and `TimeEntries`.
pub async fn read(cx: &StoreCx, task_id: Option<String>) {
    cx.commands.refresh_timer().await;
    cx.reply(Reply::TimeRunning(running_of(&cx.commands)));
    if let Some(task_id) = task_id {
        let entries = cx.commands.read_time_entries(&task_id).await;
        cx.reply(Reply::TimeEntries { task_id, entries });
    }
}

/// The timer now and once a minute, while the store runs (the engine aborts it on sign-out).
pub async fn keep_reading(cx: StoreCx) {
    loop {
        cx.commands.refresh_timer().await;
        cx.reply(Reply::TimeRunning(running_of(&cx.commands)));
        tokio::time::sleep(TIMER_EVERY).await;
    }
}

/// The report's rows for a project and period (None: the read failed).
pub async fn read_report(cx: &StoreCx, project_id: String, period: ReportPeriod) {
    let now = moduo_ui::clock::now();
    let range = report_range(period, &now, 1, None, None);
    let rows = cx
        .commands
        .time_report(&range.from, &range.to, Some(vec![project_id]))
        .await
        .map(|(rows, _cut)| rows);
    cx.reply(Reply::TimeReport(rows));
}

/// The seconds tracked this month on a project (`useProjectTime`): the report's rows summed,
/// never below zero; None when it can't be read.
pub async fn project_month_seconds(cx: &StoreCx, project_id: String) -> Option<i64> {
    let now = moduo_ui::clock::now();
    let range = report_range(ReportPeriod::ThisMonth, &now, 1, None, None);
    let (rows, _cut) = cx
        .commands
        .time_report(&range.from, &range.to, Some(vec![project_id]))
        .await?;
    let sum: f64 = rows.iter().map(|r| r.seconds).sum();
    Some((sum.round() as i64).max(0))
}

/// A write from the entries: the command, then the timer and the open task's entries read again.
pub async fn write(cx: &StoreCx, intent: TimeIntent, open: Option<String>) {
    let entries = match &open {
        Some(t) => cx.commands.read_time_entries(t).await.unwrap_or_default(),
        None => Vec::new(),
    };
    run_intent(&cx.commands, intent, &entries).await;
    read(cx, open).await;
}
