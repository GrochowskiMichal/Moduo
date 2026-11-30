//! The time commands (TV-D3, TV-D14; `commands/time.ts`): a Focus timer's start and stop, a typed
//! total, "Add time…", and editing or removing one of your own entries. Every write goes through
//! `tasks_op_track_time` (`CommandServer::track_time`), one at a time per task, shown at once and
//! settled by the server's total, which already counts everyone else's time.
//!
//! The traps this file exists for:
//!   - **A task still saving takes no time write** ("Still saving", MOD-725): sent now, it reaches a
//!     server without the task, comes back "gone" and the time silently goes back (HV-15 822-1).
//!   - **"gone" puts the shown total back**: it has no totals to settle with.
//!   - **One chain per task**: each answer's total includes every earlier write, so the last one
//!     shown is the latest.
//!   - **A stopped timer is one Focus stretch** with its end; the server stamps the entry's start
//!     from it (`ended_at - seconds`), so the saved stretch never depends on this device's copy.

use jiff::Timestamp;
use moduo_contracts::vocab::{TaskTimeAction, TaskTimeStatus};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Overlay, TasksServer};
use moduo_tasks_store::time::{TaskTimeResult, TrackTimeInput};
use serde_json::json;

use crate::rows::task_to_row;
use crate::{CommandServer, TaskCommands};

/// A change to one of your own entries (`editTimeEntry`); "" clears the note.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TimeEntryChange {
    pub seconds: Option<i64>,
    pub on: Option<String>,
    pub note: Option<String>,
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Why a time write can't be sent now (said once): true when it must not start.
    fn time_blocked(&self, id: &str) -> bool {
        let ctx = &self.0;
        ctx.edit_blocked() || ctx.saving_blocked(id)
    }

    /// Show `delta` at once, send `input` behind the task's earlier time writes, then take the
    /// server's total. None when it failed (said with `fallback`).
    async fn write_time(
        &self,
        id: &str,
        delta: i64,
        input: TrackTimeInput,
        fallback: &str,
    ) -> Option<TaskTimeResult> {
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
                    (Some(total), Some(mut task)) => {
                        task.time_spent_seconds = total;
                        write.settle(vec![(SyncTable::Tasks, vec![task_to_row(&task)])]);
                    }
                    _ => write.fail(),
                }
                Some(result)
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, fallback);
                None
            }
        };
        drop(turn);
        ctx.release_chain(id, chain);
        out
    }

    fn time_input(&self, id: &str, action: TaskTimeAction) -> TrackTimeInput {
        TrackTimeInput::new(&self.0.ws, id, action)
    }

    /// Start a Focus timer on a task (false when it can't run now). Starting a running one keeps
    /// its first start.
    pub fn start_timer(&self, id: &str) -> bool {
        if self.time_blocked(id) {
            return false;
        }
        self.0
            .timers
            .borrow_mut()
            .entry(id.to_string())
            .or_insert_with(Timestamp::now);
        true
    }

    /// When the task's timer started, if one runs.
    pub fn timer_started(&self, id: &str) -> Option<Timestamp> {
        self.0.timers.borrow().get(id).copied()
    }

    /// Stop the task's timer and save what it ran as one Focus stretch ending now. None when no
    /// timer ran, it ran under a second, or the save failed.
    pub async fn stop_timer(&self, id: &str) -> Option<TaskTimeResult> {
        // Blocked (offline, still saving): the timer keeps running, nothing is thrown away.
        if self.time_blocked(id) {
            return None;
        }
        let start = self.0.timers.borrow_mut().remove(id)?;
        let now = Timestamp::now();
        let seconds = now.duration_since(start).as_secs();
        if seconds < 1 {
            return None;
        }
        let input = TrackTimeInput {
            seconds: Some(seconds as f64),
            ended_at: Some(moduo_contracts::task_rows::iso_string(now)),
            key: Some(
                format!("focus-{id}-{}", now.as_millisecond())
                    .chars()
                    .take(64)
                    .collect(),
            ),
            ..self.time_input(id, TaskTimeAction::Focus)
        };
        self.write_time(id, seconds, input, "Couldn't save the time.")
            .await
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

    fn saved(&self, r: Option<TaskTimeResult>) -> bool {
        r.is_some_and(|r| r.status == TaskTimeStatus::Saved)
    }
}
