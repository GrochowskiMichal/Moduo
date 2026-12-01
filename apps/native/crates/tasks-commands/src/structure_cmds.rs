//! Sections, statuses and drift triage (NT-35; `commands/structure.ts`, `status.ts` :176-186,
//! `drift-triage-dialog.tsx`).
//!
//! The traps this file exists for:
//!   - **Deleting a status moves its tasks** to the category's first other status (the server's
//!     replacement); the toast says how many and where.
//!   - **Triage never says "overdue"**: Reschedule keeps the time of day, Ignore clears the stale
//!     time and keeps the task, Archive is Won't do.

use futures::FutureExt;
use jiff::{Timestamp, ToSpan};
use moduo_contracts::task_rows::iso_string;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::TasksServer;

use crate::server::StatusEdit;
use crate::{CommandServer, TaskCommands, Toast};

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    pub async fn create_section(&self, project_id: &str, name: &str) {
        let ctx = &self.0;
        let name = name.trim();
        if name.is_empty() || ctx.edit_blocked() {
            return;
        }
        match ctx.server.create_section(&ctx.ws, project_id, name).await {
            Ok(rows) => ctx.store.answer(SyncTable::Sections, rows),
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
    }

    /// Rename (`name`) or delete a section: its tasks go to "No section".
    pub async fn update_section(&self, id: &str, name: Option<&str>, deleted: bool) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        let name = name.map(str::trim).filter(|n| !n.is_empty());
        match ctx.server.update_section(&ctx.ws, id, name, deleted).await {
            Ok(rows) => {
                ctx.store.answer(SyncTable::Sections, rows);
                if deleted {
                    ctx.store.apply_live(
                        SyncTable::Sections,
                        moduo_tasks_store::store::LiveChange::Delete(id.to_string()),
                    );
                }
            }
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
    }

    /// A section's dates (the Timeline's band and diamond, `setSectionDates`): one write and, with
    /// a label, one Undo that puts the old dates back unless they changed again since.
    pub async fn set_section_dates(
        &self,
        id: &str,
        starts_on: Option<String>,
        ends_on: Option<String>,
        label: Option<String>,
    ) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        let Some(before) = ctx
            .store
            .snapshot()
            .sections
            .iter()
            .find(|s| s.id == id)
            .cloned()
        else {
            return;
        };
        if before.starts_on == starts_on && before.ends_on == ends_on {
            return;
        }
        match ctx
            .server
            .set_section_dates(&ctx.ws, id, starts_on.as_deref(), ends_on.as_deref())
            .await
        {
            Ok(rows) => ctx.store.answer(SyncTable::Sections, rows),
            Err(e) => {
                ctx.failed(&e, "Something went wrong.");
                return;
            }
        }
        let Some(label) = label else { return };
        let me = self.clone();
        let id = id.to_string();
        ctx.notifier.undo_toast(
            &label,
            Box::new(move || {
                async move {
                    let now =
                        me.0.store
                            .snapshot()
                            .sections
                            .iter()
                            .find(|s| s.id == id)
                            .cloned();
                    let Some(now) = now else { return };
                    if now.starts_on != starts_on || now.ends_on != ends_on {
                        me.0.say(Toast::info("Undo kept a newer change."));
                        return;
                    }
                    me.set_section_dates(&id, before.starts_on, before.ends_on, None)
                        .await;
                }
                .boxed_local()
            }),
        );
    }

    /// A status edit; the set comes back with the next sync.
    pub async fn edit_status(&self, op: StatusEdit) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        match ctx.server.status_op(&ctx.ws, op).await {
            Ok(said) => {
                if let Some(said) = said {
                    ctx.say(Toast::info(said));
                }
                ctx.store.sync_now().await;
            }
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
    }

    /// Drift triage: a drifted task's time moved by `days`, keeping its time of day.
    pub async fn reschedule_by_days(&self, id: &str, days: i64) {
        let Some(task) = self.0.find_live(id) else {
            return;
        };
        let Some(at) = task
            .scheduled_at
            .as_deref()
            .and_then(|s| s.parse::<Timestamp>().ok())
        else {
            return;
        };
        let now = Timestamp::now();
        // From the stale time, as many whole days as it takes to land ahead of now.
        let mut next = at + (days * 24).hours();
        while next < now {
            next += (days * 24).hours();
        }
        let change = TaskChange {
            scheduled_at: Some(Some(iso_string(next))),
            ..TaskChange::default()
        };
        self.write_task(id, &change).await;
    }

    /// Drift triage: Ignore clears the stale time; the task stays.
    pub async fn clear_schedule(&self, id: &str) {
        let change = TaskChange {
            scheduled_at: Some(None),
            ..TaskChange::default()
        };
        self.write_task(id, &change).await;
    }

    /// Drift triage: Archive is Won't do.
    pub async fn archive_task_status(&self, id: &str) {
        self.set_task_status(id, StatusTarget::Category(TaskStatusCategory::WontDo))
            .await;
    }
}
