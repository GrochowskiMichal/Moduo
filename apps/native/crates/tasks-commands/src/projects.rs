//! Project and area commands (NT-34; `commands/projects.ts`, `structure.ts`): create, rename, colour,
//! file into an area, reorder, archive, unarchive, close with Done, and delete; and areas.
//!
//! The traps this file exists for:
//!   - **The Inbox can't be renamed, archived or deleted**: refused here too, not only in the menu.
//!   - **A project write never starts half-done** (MOD-732): with "Move the open tasks", a task of
//!     it still saving says Still saving and nothing at all is sent.
//!   - **A deleted project hides at once**; Undo brings it back from Recently deleted.

use std::sync::Arc;

use futures::FutureExt;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_contracts::vocab::ProjectState;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::write_plan::WritePlan;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Overlay, TasksServer};
use serde_json::{json, Map, Value};

use crate::shared::STILL_SAVING;
use crate::{CommandServer, TaskCommands, Toast};

/// What closing a project does with its open tasks.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CloseChoice {
    /// They stay in it.
    Keep,
    /// They move to this project first.
    Move(String),
    /// Each of them is marked Won't do first.
    WontDo,
}

fn named(b: &Bucket) -> String {
    format!("“{}”", b.name)
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    fn bucket(&self, id: &str) -> Option<Bucket> {
        let snap = self.0.store.snapshot();
        snap.buckets
            .iter()
            .chain(snap.archived_buckets.iter())
            .find(|b| b.id == id)
            .cloned()
    }

    /// The Inbox is nobody's to rename, archive or delete (said once).
    fn inbox_blocked(&self, b: &Bucket) -> bool {
        if b.is_system {
            self.0.say_error("The Inbox can't be changed that way.");
            return true;
        }
        false
    }

    async fn save_project(&self, id: &str, patch: Map<String, Value>) -> Option<Value> {
        let ctx = &self.0;
        match ctx.server.update_project(&ctx.ws, id, &patch).await {
            Ok(row) => {
                ctx.store.answer(SyncTable::Buckets, vec![row.clone()]);
                Some(row)
            }
            Err(e) => {
                ctx.failed(&e, "Something went wrong.");
                None
            }
        }
    }

    pub async fn create_project(&self, name: &str, area_id: Option<&str>) -> Option<String> {
        let ctx = &self.0;
        let name = name.trim();
        if name.is_empty() || ctx.edit_blocked() {
            return None;
        }
        let mut fields = Map::new();
        fields.insert("name".into(), json!(name));
        if let Some(a) = area_id {
            fields.insert("area_id".into(), json!(a));
        }
        match ctx.server.create_project(&ctx.ws, &fields).await {
            Ok(row) => {
                let id = row["id"].as_str().map(String::from);
                ctx.store.answer(SyncTable::Buckets, vec![row]);
                id
            }
            Err(e) => {
                ctx.failed(&e, "Something went wrong.");
                None
            }
        }
    }

    pub async fn rename_project(&self, id: &str, name: &str) {
        let name = name.trim();
        let Some(b) = self.bucket(id) else { return };
        if name.is_empty() || name == b.name || self.0.edit_blocked() || self.inbox_blocked(&b) {
            return;
        }
        let mut p = Map::new();
        p.insert("name".into(), json!(name));
        self.save_project(id, p).await;
    }

    /// A label hue name, or None for neutral.
    pub async fn color_project(&self, id: &str, color: Option<&str>) {
        if self.bucket(id).is_none() || self.0.edit_blocked() {
            return;
        }
        let mut p = Map::new();
        p.insert("color".into(), color.map_or(Value::Null, |c| json!(c)));
        self.save_project(id, p).await;
    }

    /// Into an area (None: none) and, with a position, to a new place.
    pub async fn move_project(&self, id: &str, area_id: Option<&str>, position: Option<&str>) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        match ctx
            .server
            .move_project(&ctx.ws, id, area_id, position)
            .await
        {
            Ok(row) => ctx.store.answer(SyncTable::Buckets, vec![row]),
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
    }

    /// The open tasks a close moves, or None when one of them is still saving (it said so).
    fn close_moves(&self, id: &str, choice: &CloseChoice) -> Option<Vec<Arc<Task>>> {
        let CloseChoice::Move(_) = choice else {
            return Some(Vec::new());
        };
        let ctx = &self.0;
        let moves = |t: &Task| t.bucket_id == id && t.parent_id.is_none() && t.category().is_open();
        let open: Vec<Arc<Task>> = ctx
            .live_tasks()
            .iter()
            .filter(|t| moves(t))
            .cloned()
            .chain(self.queued_creates_in(id).into_iter().filter(|t| moves(t)))
            .collect();
        if open.iter().any(|t| ctx.still_saving(&t.id)) {
            ctx.say_error(STILL_SAVING);
            return None;
        }
        Some(open)
    }

    /// Captures into this project still waiting on the device (the copy may not show them yet).
    fn queued_creates_in(&self, id: &str) -> Vec<Arc<Task>> {
        let ctx = &self.0;
        ctx.store
            .outbox()
            .iter()
            .filter_map(|e| match e {
                moduo_tasks_store::store::OutboxEntry::Create { task, .. }
                    if task["bucket_id"] == json!(id) =>
                {
                    moduo_contracts::task_rows::task_row_to_model(task, &ctx.tz)
                        .ok()
                        .map(Arc::new)
                }
                _ => None,
            })
            .collect()
    }

    async fn move_open(&self, open: &[Arc<Task>], to: &str) -> bool {
        let ctx = &self.0;
        for t in open {
            let patch = TaskFieldPatch {
                bucket_id: Some(to.to_string()),
                ..TaskFieldPatch::default()
            };
            match ctx.server.op_update_task(&ctx.ws, &t.id, &patch).await {
                Ok(rows) => ctx.store.answer(SyncTable::Tasks, rows),
                Err(e) => {
                    ctx.failed(&e, "Something went wrong.");
                    return false;
                }
            }
        }
        true
    }

    /// Won't do on every unfinished task of the project (`closeOpenWork`): what each was, to put
    /// back.
    async fn mark_wont_do(&self, id: &str) -> Vec<(String, TaskChange)> {
        use moduo_contracts::vocab::TaskStatusCategory as C;
        let open = moduo_tasks_core::sidebar::project_open_work(&self.0.live_tasks(), id).open;
        let to = TaskChange {
            status_category: Some(Some(C::WontDo)),
            status: Some(C::WontDo.legacy_status()),
            ..TaskChange::default()
        };
        let mut was = Vec::new();
        for t in open {
            if let Some(WritePlan::Write(_)) = self.write_task(&t.id, &to).await {
                let back = TaskChange {
                    status_id: Some(t.status_id.clone()),
                    status_category: Some(Some(t.category())),
                    status: Some(t.status),
                    ..TaskChange::default()
                };
                was.push((t.id.clone(), back));
            }
        }
        was
    }

    /// Archive a project, its open tasks kept, moved or marked Won't do first. One Undo
    /// unarchives it and puts the marked tasks back.
    pub async fn archive_bucket(&self, id: &str, choice: CloseChoice) {
        let Some(b) = self.bucket(id) else { return };
        if self.0.edit_blocked() || self.inbox_blocked(&b) {
            return;
        }
        let Some(open) = self.close_moves(id, &choice) else {
            return;
        };
        if let CloseChoice::Move(to) = &choice {
            if !self.move_open(&open, to).await {
                return;
            }
        }
        let marked = if choice == CloseChoice::WontDo {
            self.mark_wont_do(id).await
        } else {
            Vec::new()
        };
        let mut p = Map::new();
        p.insert("archived_at".into(), json!("now"));
        if self.save_project(id, p).await.is_some() {
            let me = self.clone();
            let id = id.to_string();
            self.0.notifier.undo_toast(
                &format!("Archived {}", named(&b)),
                Box::new(move || {
                    async move {
                        me.unarchive_project(&id).await;
                        for (task, back) in marked {
                            me.write_task(&task, &back).await;
                        }
                    }
                    .boxed_local()
                }),
            );
        }
    }

    /// A project's dates (the Timeline's bar, `setProjectDates`): one write and, with a label, one
    /// Undo that puts the old dates back unless they changed again since.
    pub async fn set_project_dates(
        &self,
        id: &str,
        starts_on: Option<String>,
        target_on: Option<String>,
        label: Option<String>,
    ) {
        let Some(b) = self.bucket(id) else { return };
        let (was_start, was_target) =
            (b.starts_on.clone().flatten(), b.target_on.clone().flatten());
        if self.0.edit_blocked() || (was_start == starts_on && was_target == target_on) {
            return;
        }
        let mut p = Map::new();
        p.insert("starts_on".into(), json!(starts_on));
        p.insert("target_on".into(), json!(target_on));
        if self.save_project(id, p).await.is_none() {
            return;
        }
        let Some(label) = label else { return };
        let me = self.clone();
        let id = id.to_string();
        self.0.notifier.undo_toast(
            &label,
            Box::new(move || {
                async move {
                    let Some(now) = me.bucket(&id) else { return };
                    if now.starts_on.flatten() != starts_on || now.target_on.flatten() != target_on
                    {
                        me.0.say(Toast::info("Undo kept a newer change."));
                        return;
                    }
                    me.set_project_dates(&id, was_start, was_target, None).await;
                }
                .boxed_local()
            }),
        );
    }

    pub async fn unarchive_project(&self, id: &str) {
        if self.0.edit_blocked() {
            return;
        }
        let mut p = Map::new();
        p.insert("archived_at".into(), Value::Null);
        self.save_project(id, p).await;
    }

    /// A project's state (Done, On hold…), its open tasks kept or moved first.
    pub async fn set_project_state(&self, id: &str, state: ProjectState, choice: CloseChoice) {
        let Some(b) = self.bucket(id) else { return };
        if self.0.edit_blocked() || self.inbox_blocked(&b) {
            return;
        }
        let Some(open) = self.close_moves(id, &choice) else {
            return;
        };
        if let CloseChoice::Move(to) = &choice {
            if !self.move_open(&open, to).await {
                return;
            }
        }
        if choice == CloseChoice::WontDo {
            self.mark_wont_do(id).await;
        }
        let mut p = Map::new();
        p.insert("status".into(), json!(state.as_str()));
        self.save_project(id, p).await;
    }

    /// Delete a project: it hides at once; Undo brings it back from Recently deleted.
    pub async fn delete_project(&self, id: &str) {
        let ctx = &self.0;
        let Some(b) = self.bucket(id) else { return };
        if ctx.edit_blocked() || self.inbox_blocked(&b) {
            return;
        }
        let shown = ctx
            .store
            .begin(vec![Overlay::remove(SyncTable::Buckets, id)]);
        match ctx.server.delete_project(&ctx.ws, id).await {
            Ok(()) => {
                shown.settle(Vec::new());
                ctx.store.apply_live(
                    SyncTable::Buckets,
                    moduo_tasks_store::store::LiveChange::Delete(id.to_string()),
                );
                let me = self.clone();
                let id = id.to_string();
                ctx.notifier.undo_toast(
                    &format!("Deleted {}", named(&b)),
                    Box::new(move || async move { me.restore_project(&id).await }.boxed_local()),
                );
            }
            Err(e) => {
                shown.fail();
                ctx.failed(&e, "Something went wrong.");
            }
        }
    }

    pub async fn restore_project(&self, id: &str) {
        let ctx = &self.0;
        match ctx.server.restore_project(&ctx.ws, id).await {
            Ok(()) => {
                ctx.say(Toast::info("Restored"));
                ctx.store.sync_now().await;
            }
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
    }

    /// Rename an area (`name`) or delete it (its projects become area-less).
    pub async fn update_area(&self, id: &str, name: Option<&str>, deleted: bool) {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return;
        }
        let name = name.map(str::trim).filter(|n| !n.is_empty());
        match ctx.server.update_area(&ctx.ws, id, name, deleted).await {
            Ok(rows) => ctx.store.answer(SyncTable::Areas, rows),
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
        if deleted {
            ctx.store.apply_live(
                SyncTable::Areas,
                moduo_tasks_store::store::LiveChange::Delete(id.to_string()),
            );
        }
    }

    pub async fn create_area(&self, name: &str) {
        let ctx = &self.0;
        let name = name.trim();
        if name.is_empty() || ctx.edit_blocked() {
            return;
        }
        match ctx.server.create_area(&ctx.ws, name).await {
            Ok(rows) => ctx.store.answer(SyncTable::Areas, rows),
            Err(e) => ctx.failed(&e, "Something went wrong."),
        }
    }
}
