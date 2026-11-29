//! Work sessions and reminders (`commands/activity.ts`, NT-23). Each op answers the task's rows of
//! that table (sessions: everyone's; reminders: mine), which become the copy; a removal is shown at
//! once and forgotten once the server has it; a refusal says why and puts back only its own change.

use moduo_contracts::vocab::TaskReminderKind;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, Overlay, TasksServer};
use serde_json::json;

use crate::server::CommandServer;
use crate::TaskCommands;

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
        match ctx.server.reminders_restore(&ctx.ws, task_id).await {
            Ok(rows) => ctx.store.answer(SyncTable::Reminders, rows),
            Err(e) => ctx.failed(&e, "Couldn’t restore the reminder. Try again."),
        }
    }
}
