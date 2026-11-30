//! Recently deleted (NT-49; `runtime.web.structure.ts` :482-534, `commands/projects.ts`
//! `restoreFromTrash`, `deleteForever`): read it, restore an entry, delete one forever. Thin: each
//! is one op through `CommandServer`.
//!
//! The traps: Recently deleted is read on demand, never synced, so `list_trash` answers it to the
//! caller (the view keeps it); a Restore brings rows back, so the store syncs before it says so;
//! and Delete forever has no Undo (the view asks first, never a toast).

use moduo_supabase::{Client, Order};
use moduo_tasks_core::trash::{trash_from_rows, TasksTrash, TrashKind};
use moduo_tasks_core::TRASH_DAYS;
use moduo_tasks_store::store::{ServerError, TasksServer};
use serde_json::Value;

use crate::server::TrashRows;
use crate::{CommandServer, TaskCommands, Toast};

/// Rows read per table (the web app's read caps page through more; a 30-day trash stays small).
const TRASH_CAP: usize = 5000;

/// The deleted projects and tasks of the last 30 days that the reader can see, newest first.
pub(crate) async fn read_trash(client: &Client, ws: &str) -> Result<TrashRows, ServerError> {
    let since =
        (jiff::Timestamp::now() - jiff::SignedDuration::from_hours(24 * TRASH_DAYS)).to_string();
    let read = |table: &'static str| {
        client
            .from(table)
            .select("*")
            .eq("workspace_id", ws)
            .gte("deleted_at", &since)
            .order("deleted_at", Order::Desc)
            .order("id", Order::Asc)
            .limit(TRASH_CAP)
            .fetch::<Value>()
    };
    let (buckets, tasks) = futures::join!(read("buckets"), read("tasks"));
    Ok((buckets?, tasks?))
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Recently deleted, or None when it can't be read (said once).
    pub async fn list_trash(&self) -> Option<TasksTrash> {
        let ctx = &self.0;
        match ctx.server.list_trash(&ctx.ws).await {
            Ok((buckets, tasks)) => Some(trash_from_rows(&buckets, &tasks)),
            Err(e) => {
                ctx.failed(&e, "Couldn't read Recently deleted.");
                None
            }
        }
    }

    /// Restore: "“Name” restored" once the store has what came back. True when it went through.
    pub async fn restore_trash(&self, kind: TrashKind, id: &str, label: Option<&str>) -> bool {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return false;
        }
        match ctx.server.trash_op(&ctx.ws, kind, id, false).await {
            Ok(()) => {
                ctx.store.sync_now().await;
                ctx.say(Toast::info(match label {
                    Some(l) => format!("“{l}” restored"),
                    None => "Restored".into(),
                }));
                true
            }
            Err(e) => {
                ctx.failed(&e, "Couldn't restore it.");
                false
            }
        }
    }

    /// Delete forever (files included, no Undo). True when it went through.
    pub async fn purge_trash(&self, kind: TrashKind, id: &str) -> bool {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return false;
        }
        match ctx.server.trash_op(&ctx.ws, kind, id, true).await {
            Ok(()) => true,
            Err(e) => {
                ctx.failed(&e, "Couldn't delete it forever.");
                false
            }
        }
    }
}
