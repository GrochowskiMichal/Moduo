//! Tags on tasks through the one workspace tag store (`commands/tags.ts`, TV-T1): attach or detach
//! an existing tag, or make one by name and attach it in one step.

use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, TasksServer};

use crate::server::CommandServer;
use crate::TaskCommands;

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Attach or detach an existing tag on a task.
    pub async fn toggle_task_tag(&self, task_id: &str, tag_id: &str) {
        let ctx = &self.0;
        if ctx.edit_blocked() || ctx.saving_blocked(task_id) {
            return;
        }
        let snap = ctx.store.snapshot();
        let link = snap
            .tag_links
            .iter()
            .find(|l| l.entity_type == "task" && l.entity_id == task_id && l.tag_id == tag_id)
            .map(|l| l.id.clone());
        drop(snap);
        match link {
            Some(link_id) => match ctx.server.detach_tag(&ctx.ws, tag_id, task_id).await {
                Ok(()) => ctx
                    .store
                    .apply_live(SyncTable::TagLinks, LiveChange::Delete(link_id)),
                Err(e) => ctx.failed(&e, "Couldn’t remove the tag."),
            },
            None => match ctx.server.attach_tag(&ctx.ws, tag_id, task_id).await {
                Ok(row) => ctx.store.answer(SyncTable::TagLinks, vec![row]),
                Err(e) => ctx.failed(&e, "Couldn’t add the tag."),
            },
        }
    }

    /// Attach the tag with this name, or make it and attach it.
    pub async fn create_tag_for_task(&self, name: &str, task_id: &str) {
        let ctx = &self.0;
        let name = name.trim();
        if name.is_empty() || ctx.edit_blocked() || ctx.saving_blocked(task_id) {
            return;
        }
        let lower = name.to_lowercase();
        let existing = ctx
            .store
            .snapshot()
            .tags
            .iter()
            .find(|t| t.deleted_at.is_none() && t.name.to_lowercase() == lower)
            .map(|t| t.id.clone());
        let tag_id = match existing {
            Some(id) => id,
            None => match ctx.server.create_tag(&ctx.ws, name).await {
                Ok(row) => {
                    let id = row
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .to_string();
                    ctx.store.answer(SyncTable::Tags, vec![row]);
                    id
                }
                Err(e) => {
                    ctx.failed(&e, "Couldn’t make the tag.");
                    return;
                }
            },
        };
        if tag_id.is_empty() {
            return;
        }
        match ctx.server.attach_tag(&ctx.ws, &tag_id, task_id).await {
            Ok(row) => ctx.store.answer(SyncTable::TagLinks, vec![row]),
            Err(e) => ctx.failed(&e, "Couldn’t add the tag."),
        }
    }
}
