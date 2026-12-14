//! The queue commands (NT-40; `commands/queue.ts`): line a task up (at the end or on top), take it
//! out, toggle it, move it to the end, reorder it. Each op answers my whole queue, which replaces
//! my slice of the copy (the kernel's `replaceSlice`).
//!
//! The traps this file exists for:
//!   - **A queue op's answer replaces the whole slice**: rows of mine it doesn't carry are gone.
//!   - **A task still saving takes no queue op** ("Still saving"): the server doesn't have it yet.

use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::TasksServer;
use serde_json::Value;

use crate::server::QueueEdit;
use crate::{CommandServer, TaskCommands, Toast};

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    fn queued_ids(&self) -> Vec<String> {
        let ctx = &self.0;
        ctx.store
            .snapshot()
            .queue
            .iter()
            .filter(|e| e.user_id == ctx.user_id)
            .map(|e| e.task_id.clone())
            .collect()
    }

    /// Whether the task is in my queue.
    pub fn is_queued(&self, id: &str) -> bool {
        self.queued_ids().iter().any(|q| q == id)
    }

    async fn queue_edit(&self, task_id: &str, op: QueueEdit) -> bool {
        let ctx = &self.0;
        if ctx.edit_blocked() || ctx.saving_blocked(task_id) {
            return false;
        }
        match ctx.server.queue_op(&ctx.ws, op).await {
            Ok(rows) => {
                // My slice is the answer: rows of mine it doesn't carry are gone.
                let kept: Vec<&str> = rows.iter().filter_map(|r| r["id"].as_str()).collect();
                let snap = ctx.store.snapshot();
                let gone: Vec<String> = snap
                    .queue
                    .iter()
                    .filter(|e| e.user_id == ctx.user_id && !kept.contains(&e.id.as_str()))
                    .map(|e| e.id.clone())
                    .collect();
                drop(snap);
                ctx.forget_queue(&gone);
                ctx.store
                    .answer(SyncTable::Queue, rows.into_iter().collect::<Vec<Value>>());
                true
            }
            Err(e) => {
                ctx.failed(&e, "Something went wrong.");
                false
            }
        }
    }

    /// Line a task up: `top` puts it first ("Focus on this"), else at the end.
    pub async fn add_to_queue(&self, id: &str, top: bool) -> bool {
        let at = if top { "top" } else { "end" };
        self.queue_edit(
            id,
            QueueEdit::Add {
                task_id: id.into(),
                at: at.into(),
            },
        )
        .await
    }

    pub async fn remove_from_queue(&self, id: &str) -> bool {
        self.queue_edit(id, QueueEdit::Remove { task_id: id.into() })
            .await
    }

    /// q: in or out of my queue.
    pub async fn toggle_queue(&self, id: &str) {
        let ctx = &self.0;
        if self.is_queued(id) {
            if self.remove_from_queue(id).await {
                ctx.say(Toast::info("Removed from Focus"));
            }
        } else if self.add_to_queue(id, false).await {
            ctx.say(Toast::info("Added to Focus"));
        }
    }

    /// ⇧F "Focus on this": first in my queue.
    pub async fn focus_on_task(&self, id: &str) -> bool {
        self.add_to_queue(id, true).await
    }

    /// Skip: to the end of my queue.
    pub async fn move_queued_to_end(&self, id: &str) -> bool {
        self.queue_edit(id, QueueEdit::MoveToEnd { task_id: id.into() })
            .await
    }

    /// Up next's reorder: right after `after`, or first.
    pub async fn reorder_queue(&self, id: &str, after: Option<&str>) -> bool {
        self.queue_edit(
            id,
            QueueEdit::Reorder {
                task_id: id.into(),
                after: after.map(String::from),
            },
        )
        .await
    }
}
