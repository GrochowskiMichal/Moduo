//! The time commands (TV-D3, TV-D14; `commands/time.ts`): a typed total, "Add time…", editing or
//! removing one of your own entries (with Undo, NT-56), and the on-demand reads (your entries, the
//! report). The timer's start and stop are `timer_cmds` (on the server, NT-56). Every write goes through
//! `tasks_op_track_time` (`CommandServer::track_time`), one at a time per task, shown at once and
//! settled by the server's total, which already counts everyone else's time.
//!
//! The traps this file exists for:
//!   - **A task still saving takes no time write** ("Still saving", MOD-725): sent now, it reaches a
//!     server without the task, comes back "gone" and the time silently goes back (HV-15 822-1).
//!   - **"gone" puts the shown total back**: it has no totals to settle with.
//!   - **One chain per task**: each answer's total includes every earlier write, so the last one
//!     shown is the latest.
//!   - **Entries and the report are read on demand**, never kept in the store.

use futures::FutureExt as _;
use jiff::Timestamp;
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_contracts::vocab::{TaskTimeAction, TaskTimeStatus};
use moduo_tasks_core::is_unsaved_task_id;
use moduo_tasks_core::time_report::entry_day;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Overlay, ServerError, TasksServer};
use moduo_tasks_store::time::{TaskTimeEntry, TaskTimeResult, TimeReportQuery, TrackTimeInput};
use serde_json::json;

use crate::rows::task_to_row;
use crate::{CommandServer, TaskCommands, Toast};

/// One of your entries as the views take it (the row shape).
fn entry_row(e: &TaskTimeEntry) -> TaskTimeEntryRow {
    TaskTimeEntryRow {
        id: e.id.clone(),
        task_id: e.task_id.clone(),
        kind: e.kind.as_str().into(),
        seconds: e.seconds as f64,
        started_at: e.started_at.clone(),
        ended_at: e.ended_at.clone(),
        entry_on: e.entry_on.clone(),
        note: e.note.clone(),
        reason: e.reason.clone(),
        run_id: e.run_id.clone(),
        created_at: e.created_at.clone(),
    }
}

/// "45m" · "1h 30m" from seconds, to the nearest minute (`formatTracked`).
fn format_tracked(seconds: i64) -> String {
    moduo_tasks_core::upcoming::format_duration((seconds.max(0) + 30) / 60)
}

fn report_row(r: &moduo_tasks_store::time::TimeReportRow) -> TimeReportRow {
    TimeReportRow {
        entry_id: r.entry_id.clone(),
        task_id: r.task_id.clone(),
        task_title: r.task_title.clone(),
        project_id: r.project_id.clone(),
        project_name: r.project_name.clone(),
        project_is_inbox: Some(r.project_is_inbox),
        user_id: r.user_id.clone(),
        is_mine: r.is_mine,
        entry_day: r.day.clone(),
        seconds: r.seconds as f64,
        kind: r.kind.as_str().into(),
        reason: r.reason.clone(),
        note: r.note.clone(),
    }
}

/// A change to one of your own entries (`editTimeEntry`); "" clears the note.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TimeEntryChange {
    pub seconds: Option<i64>,
    pub on: Option<String>,
    pub note: Option<String>,
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Why a time write can't be sent now (said once): true when it must not start.
    pub(crate) fn time_blocked(&self, id: &str) -> bool {
        let ctx = &self.0;
        ctx.edit_blocked() || ctx.saving_blocked(id)
    }

    /// Show `delta` at once, send `input` behind the task's earlier time writes, then take the
    /// server's total. None when it failed (said with `fallback`).
    pub(crate) async fn write_time(
        &self,
        id: &str,
        delta: i64,
        input: TrackTimeInput,
        fallback: &str,
    ) -> Option<TaskTimeResult> {
        match self.send_time(id, delta, input).await {
            Ok(result) => Some(result),
            Err(e) => {
                self.0.failed(&e, fallback);
                None
            }
        }
    }

    /// As `write_time`, the failure handed back unsaid (a resend decides what to say).
    pub(crate) async fn send_time(
        &self,
        id: &str,
        delta: i64,
        input: TrackTimeInput,
    ) -> Result<TaskTimeResult, ServerError> {
        let ctx = &self.0;
        let chain = ctx.chain(id);
        let turn = chain.lock().await;
        let before = ctx.find(id).map(|t| t.time_spent_seconds);
        let shown = before.map(|b| (b + delta).max(0));
        let changes = match (before, shown) {
            (Some(b), Some(s)) if b != s => vec![Overlay::patch(
                SyncTable::Tasks,
                id,
                json!({"time_spent_seconds": s}),
            )],
            _ => vec![],
        };
        let write = ctx.store.begin(changes);
        let sent = ctx.server.track_time(&input).await;
        let out = match sent {
            Ok(result) => {
                match (result.total_seconds, ctx.find(id)) {
                    (Some(total), Some(task)) => {
                        let mut task = task.to_owned_row();
                        task.time_spent_seconds = total;
                        write.settle(vec![(SyncTable::Tasks, vec![task_to_row(&task)])]);
                    }
                    _ => write.fail(),
                }
                Ok(result)
            }
            Err(e) => {
                write.fail();
                Err(e)
            }
        };
        drop(turn);
        ctx.release_chain(id, chain);
        out
    }

    fn time_input(&self, id: &str, action: TaskTimeAction) -> TrackTimeInput {
        TrackTimeInput::new(&self.0.ws, id, action)
    }

    /// Set the tracked total to a typed value: one adjustment makes it exactly that.
    pub async fn set_time_spent(&self, id: &str, seconds: i64) -> bool {
        if self.time_blocked(id) {
            return false;
        }
        let total = seconds.max(0);
        let before = self
            .0
            .find(id)
            .map(|t| t.time_spent_seconds)
            .unwrap_or(total);
        let input = TrackTimeInput {
            seconds: Some(total as f64),
            ..self.time_input(id, TaskTimeAction::SetTotal)
        };
        self.write_time(id, total - before, input, "Couldn't save the time.")
            .await
            .is_some()
    }

    /// "Add time…": log `seconds` on a day (YYYY-MM-DD) with an optional note, as your own entry.
    /// True once saved; a resend after a lost answer counts once (the key).
    pub async fn add_time(&self, id: &str, seconds: i64, on: &str, note: Option<&str>) -> bool {
        if self.time_blocked(id) {
            return false;
        }
        let note = note.map(str::trim).filter(|n| !n.is_empty());
        let now = Timestamp::now().as_nanosecond();
        let input = TrackTimeInput {
            seconds: Some(seconds as f64),
            on: Some(on.into()),
            note: note.map(String::from),
            key: Some(format!("add-{id}-{now}").chars().take(64).collect()),
            ..self.time_input(id, TaskTimeAction::Add)
        };
        matches!(
            self.write_time(id, seconds, input, "Couldn't log the time.")
                .await
                .map(|r| r.status),
            Some(TaskTimeStatus::Saved | TaskTimeStatus::Duplicate)
        )
    }

    /// Change one of your own logged or Focus entries; `delta` is the length's change, for the
    /// total shown until the server answers.
    pub async fn edit_time_entry(
        &self,
        id: &str,
        entry_id: &str,
        change: TimeEntryChange,
        delta: i64,
    ) -> bool {
        if self.time_blocked(id) {
            return false;
        }
        let input = TrackTimeInput {
            entry_id: Some(entry_id.into()),
            seconds: change.seconds.map(|s| s as f64),
            on: change.on,
            note: change.note,
            ..self.time_input(id, TaskTimeAction::Edit)
        };
        self.saved(
            self.write_time(id, delta, input, "Couldn't change the entry.")
                .await,
        )
    }

    /// Remove one of your own logged or Focus entries (`seconds`: its length, shown at once).
    pub async fn remove_time_entry(&self, id: &str, entry_id: &str, seconds: i64) -> bool {
        if self.time_blocked(id) {
            return false;
        }
        let input = TrackTimeInput {
            entry_id: Some(entry_id.into()),
            ..self.time_input(id, TaskTimeAction::Remove)
        };
        self.saved(
            self.write_time(id, -seconds, input, "Couldn't remove the entry.")
                .await,
        )
    }

    /// Your own entries on a task, newest first (none for a task not saved yet, or unread).
    pub async fn my_time_entries(&self, id: &str) -> Vec<TaskTimeEntryRow> {
        self.read_time_entries(id).await.unwrap_or_default()
    }

    /// As `my_time_entries`; None when they couldn't be read (the view says so).
    pub async fn read_time_entries(&self, id: &str) -> Option<Vec<TaskTimeEntryRow>> {
        if is_unsaved_task_id(id) {
            return Some(Vec::new());
        }
        let list = self.0.server.time_entries(&self.0.ws, id).await.ok()?;
        Some(list.iter().map(entry_row).collect())
    }

    /// The report from `from` to `to` (YYYY-MM-DD, the person's zone), for `project_ids` or the
    /// whole workspace: its rows and whether the cap cut it short. None when it couldn't be read.
    pub async fn time_report(
        &self,
        from: &str,
        to: &str,
        project_ids: Option<Vec<String>>,
    ) -> Option<(Vec<TimeReportRow>, bool)> {
        let query = TimeReportQuery {
            workspace_id: self.0.ws.clone(),
            from: from.into(),
            to: to.into(),
            project_ids,
            client_contact_id: None,
            zone: self.0.tz.iana_name().map(String::from),
        };
        let report = self.0.server.time_report(&query).await.ok()?;
        Some((
            report.rows.iter().map(report_row).collect(),
            report.truncated,
        ))
    }

    /// Remove one of your entries, with "Removed 1h · Undo": Undo logs the same time back on the
    /// same day, with its note (as React, for an entry of one minute to a day).
    pub async fn remove_entry_with_undo(&self, entry: &TaskTimeEntryRow) -> bool {
        let seconds = entry.seconds.round() as i64;
        if !self
            .remove_time_entry(&entry.task_id, &entry.id, seconds)
            .await
        {
            return false;
        }
        let label = format!("Removed {}", format_tracked(seconds));
        if !(60..=86_400).contains(&seconds) {
            self.0.say(Toast::info(label));
            return true;
        }
        let (c, task, day, note) = (
            self.clone(),
            entry.task_id.clone(),
            entry_day(entry, &self.0.tz),
            entry.note.clone(),
        );
        let undo = move || {
            async move {
                c.add_time(&task, seconds, &day, note.as_deref()).await;
            }
            .boxed_local()
        };
        self.0.notifier.undo_toast(&label, Box::new(undo));
        true
    }

    /// Change one of your entries' length, with an Undo that puts `was` back.
    pub async fn edit_entry_with_undo(
        &self,
        task_id: &str,
        entry_id: &str,
        seconds: i64,
        was: i64,
    ) -> bool {
        let change = TimeEntryChange {
            seconds: Some(seconds),
            ..TimeEntryChange::default()
        };
        if !self
            .edit_time_entry(task_id, entry_id, change, seconds - was)
            .await
        {
            return false;
        }
        if seconds == was {
            return true;
        }
        let (c, task, entry) = (self.clone(), task_id.to_string(), entry_id.to_string());
        let undo = move || {
            async move {
                let back = TimeEntryChange {
                    seconds: Some(was),
                    ..TimeEntryChange::default()
                };
                c.edit_time_entry(&task, &entry, back, was - seconds).await;
            }
            .boxed_local()
        };
        let label = format!("Entry set to {}", format_tracked(seconds));
        self.0.notifier.undo_toast(&label, Box::new(undo));
        true
    }

    fn saved(&self, r: Option<TaskTimeResult>) -> bool {
        r.is_some_and(|r| r.status == TaskTimeStatus::Saved)
    }
}
