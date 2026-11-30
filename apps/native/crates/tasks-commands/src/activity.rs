//! Work sessions and reminders (`commands/activity.ts`, NT-23). Each op answers the task's rows of
//! that table (sessions: everyone's; reminders: mine), which become the copy; a removal is shown at
//! once and forgotten once the server has it; a refusal says why and puts back only its own change.

use moduo_contracts::model::TaskReminder;
use moduo_contracts::vocab::TaskReminderKind;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, Overlay, TasksServer};
use serde_json::json;

use crate::server::CommandServer;
use crate::TaskCommands;

/// A paused reminder at a set time that has gone by: it can't come back (`pausedAndPassed`).
pub(crate) fn passed(r: &TaskReminder, now: jiff::Timestamp) -> bool {
    r.kind == TaskReminderKind::At
        && r.at
            .as_deref()
            .and_then(|a| a.parse::<jiff::Timestamp>().ok())
            .is_some_and(|at| at <= now)
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    pub async fn add_session(&self, task_id: &str, starts_at: &str, ends_at: &str) {
        let ctx = &self.0;
        if ctx.edit_blocked() || ctx.saving_blocked(task_id) {
            return;
        }
        match ctx
            .server
            .session_add(&ctx.ws, task_id, starts_at, ends_at)
            .await
        {
            Ok(rows) => ctx.store.answer(SyncTable::Sessions, rows),
            Err(e) => ctx.failed(&e, "Couldn’t schedule the session."),
        }
    }

    /// Move or resize a session; its person stays.
    pub async fn update_session(&self, session_id: &str, starts_at: &str, ends_at: &str) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        let write = ctx.store.begin(vec![Overlay::patch(
            SyncTable::Sessions,
            session_id,
            json!({ "starts_at": starts_at, "ends_at": ends_at }),
        )]);
        match ctx
            .server
            .session_update(&ctx.ws, session_id, starts_at, ends_at)
            .await
        {
            Ok(rows) => write.settle(vec![(SyncTable::Sessions, rows)]),
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t move the session.");
            }
        }
    }

    pub async fn remove_session(&self, session_id: &str) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        let write = ctx
            .store
            .begin(vec![Overlay::remove(SyncTable::Sessions, session_id)]);
        match ctx.server.session_remove(&ctx.ws, session_id).await {
            Ok(rows) => {
                ctx.store
                    .apply_live(SyncTable::Sessions, LiveChange::Delete(session_id.into()));
                write.settle(vec![(SyncTable::Sessions, rows)]);
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t remove the session.");
            }
        }
    }

    /// One of my reminders: at a time, or a day or an hour before due.
    pub async fn add_reminder(&self, task_id: &str, kind: TaskReminderKind, at: Option<&str>) {
        let ctx = &self.0;
        if ctx.offline() {
            ctx.say_offline();
            return;
        }
        if ctx.saving_blocked(task_id) {
            return;
        }
        match ctx.server.reminder_add(&ctx.ws, task_id, kind, at).await {
            Ok(rows) => ctx.store.answer(SyncTable::Reminders, rows),
            Err(e) => ctx.failed(&e, "Couldn’t set the reminder."),
        }
    }

    pub async fn remove_reminder(&self, reminder_id: &str) {
        let ctx = &self.0;
        if ctx.offline() {
            ctx.say_offline();
            return;
        }
        let write = ctx
            .store
            .begin(vec![Overlay::remove(SyncTable::Reminders, reminder_id)]);
        match ctx.server.reminder_remove(&ctx.ws, reminder_id).await {
            Ok(rows) => {
                ctx.store
                    .apply_live(SyncTable::Reminders, LiveChange::Delete(reminder_id.into()));
                write.settle(vec![(SyncTable::Reminders, rows)]);
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t remove the reminder.");
            }
        }
    }

    /// Bring back the reminders Backlog or Won't do paused (TV-D12).
    pub async fn restore_reminders(&self, task_id: &str) {
        let ctx = &self.0;
        if ctx.offline() {
            ctx.say_offline();
            return;
        }
        let paused: Vec<String> = ctx
            .store
            .snapshot()
            .reminders
            .iter()
            .filter(|r| r.task_id == task_id && r.user_id == ctx.user_id)
            .filter(|r| r.suspended_at.is_some() && r.fired_at.is_none())
            .map(|r| r.id.clone())
            .collect();
        // Shown at once: the paused ones read as set again until the server answers.
        let write = ctx.store.begin(
            paused
                .iter()
                .map(|id| Overlay::patch(SyncTable::Reminders, id, json!({ "suspended_at": null })))
                .collect(),
        );
        match ctx.server.reminders_restore(&ctx.ws, task_id).await {
            Ok(rows) => {
                let back = rows.iter().any(|r| {
                    r.get("id")
                        .and_then(|v| v.as_str())
                        .is_some_and(|id| paused.iter().any(|p| p == id))
                        && r.get("suspended_at").is_none_or(|v| v.is_null())
                });
                write.settle(vec![(SyncTable::Reminders, rows)]);
                if !back && !paused.is_empty() {
                    ctx.say_error(if paused.len() == 1 {
                        "Its time has already passed."
                    } else {
                        "Their times have already passed."
                    });
                }
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t restore the reminder. Try again.");
            }
        }
    }
}
