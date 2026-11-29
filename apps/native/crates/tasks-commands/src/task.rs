//! A task's own commands (`task.ts`): create, edit (field by field, or through an intent op),
//! delete and restore, subtasks, the parent, and blocked-by edges. A drop's write is `drop`.
//!
//! The traps this file exists for:
//!   - **One plan per edit.** `write_task` asks `plan_task_write` whether the write may start and
//!     what shows at once; only the ops it goes by are picked here.
//!   - **Only a lone status change waits** behind a capture still saving or an older check-off on
//!     its way (the store queues it); any other write says "Still saving" (MOD-724).
//!   - **Delete's Undo writes back only the stamp and the parent links** of the subtasks still at
//!     the top level, so edits made meanwhile survive (TV-D1).

use futures::FutureExt;
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::{task_row_to_model, TaskFieldPatch};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::positions::end_position;
use moduo_tasks_core::write_plan::{
    handed_out_of_sight, plan_task_write, queue_follow_of, TaskWrite, WritePlan, WriteRefusal,
};
use moduo_tasks_core::{is_unsaved_task_id, make_task, NewTask};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{
    new_entry_id, LiveChange, OutboxEntry, Overlay, StatusInput, TasksServer,
};
use serde_json::{json, Value};

use crate::rows::{change_fields, task_to_row};
use crate::shared::{overlays, task_patch, NO_EDIT, STILL_SAVING};
use crate::{CommandServer, TaskCommands, Toast};

/// A new task's fields, as the surfaces give them (the place is worked out here).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct NewTaskInput {
    pub bucket_id: String,
    pub title: String,
    pub parent_id: Option<String>,
}

fn is_empty(p: &TaskFieldPatch) -> bool {
    *p == TaskFieldPatch::default()
}

/// Would a blocker → task edge close a loop (`wouldCreateCycle`): does `task` already wait on
/// `blocker`'s chain the other way?
fn would_create_cycle(blocker: &str, task: &str, edges: &[(String, String)]) -> bool {
    let mut seen = std::collections::HashSet::new();
    let mut stack = vec![task.to_string()];
    while let Some(at) = stack.pop() {
        if at == blocker {
            return true;
        }
        if !seen.insert(at.clone()) {
            continue;
        }
        stack.extend(
            edges
                .iter()
                .filter(|(b, _)| *b == at)
                .map(|(_, d)| d.clone()),
        );
    }
    false
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Create a task (shown at once). The saved task, or None when it wasn't created (or waits
    /// on the device).
    pub async fn create_task(&self, fields: NewTaskInput) -> Option<Task> {
        self.create_task_with(fields, false).await
    }

    /// Create a task straight into my queue (`createQueuedTask`, "Add to Focus"): queued once the
    /// server has it, or once it is sent when it waits on the device.
    pub async fn create_queued_task(&self, fields: NewTaskInput) -> Option<Task> {
        self.create_task_with(fields, true).await
    }

    async fn create_task_with(&self, fields: NewTaskInput, queue: bool) -> Option<Task> {
        let ctx = &self.0;
        if !ctx.can_edit.get() {
            ctx.say_error(NO_EDIT);
            return None;
        }
        let live = ctx.live_tasks();
        let position = end_position(
            live.iter()
                .filter(|t| t.bucket_id == fields.bucket_id)
                .map(|t| t.position.as_str()),
        );
        let parent_id = fields.parent_id.clone();
        let mut optimistic = make_task(
            NewTask {
                workspace_id: ctx.ws.clone(),
                bucket_id: fields.bucket_id,
                title: fields.title,
                position,
                parent_id: parent_id.clone(),
                ..NewTask::default()
            },
            &ctx.tz,
        );
        optimistic.creator_id = ctx.user_id.clone();
        if optimistic.assignee_id.as_deref().is_none_or(str::is_empty) {
            optimistic.assignee_id = Some(ctx.user_id.clone());
        }
        let own_id = new_entry_id();
        // A subtask of a task still waiting on the device waits behind it: the outbox sends in
        // order, so the parent goes first. Sent live, the server wouldn't have the parent yet.
        if parent_id
            .as_deref()
            .is_some_and(|p| ctx.is_queued_create(p))
        {
            optimistic.id = own_id;
            ctx.store.enqueue(OutboxEntry::create(
                &new_entry_id(),
                task_to_row(&optimistic),
            ));
            return None;
        }
        optimistic.id = format!("tmp-{own_id}");
        match ctx.store.send_create(task_to_row(&optimistic), queue).await {
            Ok(created) => created
                .saved
                .and_then(|row| task_row_to_model(&row, &ctx.tz).ok()),
            Err(e) => {
                ctx.failed(&e, "Couldn't create task.");
                None
            }
        }
    }

    /// Whether an edit that isn't a lone status change must wait: a capture still saving, or a
    /// status change riding with other fields past an older check-off still on its way (MOD-724).
    fn mixed_write_blocked(&self, id: &str, changes_status: bool) -> bool {
        let ctx = &self.0;
        if ctx.saving_blocked(id) {
            return true;
        }
        if !changes_status || ctx.offline() || !ctx.store.status_must_wait(id) {
            return false;
        }
        ctx.say_error(STILL_SAVING);
        true
    }

    /// Edit one task: the decision and what shows at once are `plan_task_write`'s. Answers the
    /// plan (None for a task the copy doesn't have), so a status command follows up only on a
    /// write that started.
    pub async fn write_task(&self, id: &str, patch: &TaskChange) -> Option<WritePlan> {
        let ctx = &self.0;
        let existing = ctx.find(id)?;
        let plan = plan_task_write(&existing, patch, &ctx.plan_context());
        let w: &TaskWrite = match &plan {
            WritePlan::Refused {
                reason,
                project_name,
            } => {
                ctx.say_refused(*reason, project_name.as_deref());
                return Some(plan);
            }
            WritePlan::Noop => return Some(plan),
            WritePlan::Write(w) => w,
        };
        let status_only = w.status.is_some()
            && is_empty(&w.fields)
            && w.scheduled_at.is_none()
            && w.assignee_id.is_none();
        if !status_only && self.mixed_write_blocked(id, w.status.is_some()) {
            return Some(WritePlan::Refused {
                reason: WriteRefusal::StillSaving,
                project_name: None,
            });
        }
        let follow = &w.follow_ups;
        // Assigning a backlog task or giving it a due date offers to plan it (REPLAN 53).
        if follow.move_to_todo {
            let title = if existing.title.trim().is_empty() {
                "This task"
            } else {
                existing.title.trim()
            };
            ctx.say(
                Toast::info(format!("{title} is still in Backlog"))
                    .with_description("Backlog tasks stay out of My tasks, Upcoming and Focus."),
            );
        }
        if let Some(next) = &follow.next_occurrence {
            ctx.say(Toast::info(format!("Done — next: {next}")));
        }
        // Out of Backlog or Won't do into an open status: offer the paused reminders back, once
        // (TV-D12, `offerReminderRestore`). Not offline, never with nothing paused.
        if follow.restore_reminders && !ctx.offline() {
            let now = jiff::Timestamp::now();
            let paused = ctx
                .store
                .snapshot()
                .reminders
                .iter()
                .filter(|r| r.task_id == id && r.user_id == ctx.user_id)
                .filter(|r| r.suspended_at.is_some() && r.fired_at.is_none())
                .filter(|r| !crate::activity::passed(r, now))
                .count();
            if paused > 0 {
                let me = self.clone();
                let task_id = id.to_string();
                let label = if paused == 1 {
                    "Restore the reminder?".to_string()
                } else {
                    format!("Restore {paused} reminders?")
                };
                ctx.notifier.action_toast(
                    &label,
                    "Restore",
                    Box::new(move || {
                        async move { me.restore_reminders(&task_id).await }.boxed_local()
                    }),
                );
            }
        }
        let mut shown = w.shown.clone();
        shown.assignee_id = None;
        // Assignment is an intent op (tasks.assign); the rest of the patch, if any, lands first,
        // and an edit that failed (or couldn't start) assigns nothing.
        if let Some(assignee) = w.assignee_id.clone() {
            // Offline or without access: said once, nothing goes.
            if ctx.edit_blocked() {
                return Some(plan);
            }
            let in_inbox = ctx
                .store
                .snapshot()
                .buckets
                .iter()
                .any(|b| b.id == existing.bucket_id && b.is_system);
            if in_inbox && !is_empty(&w.columns) {
                self.edit_and_assign(&existing, w, assignee.as_deref())
                    .await;
                return Some(plan);
            }
            if !is_empty(&w.columns) && self.write_rest(&existing, w, &shown).await.is_err() {
                return Some(plan);
            }
            self.assign(&existing, assignee.as_deref()).await;
            return Some(plan);
        }
        let _ = self.write_rest(&existing, w, &shown).await;
        Some(plan)
    }

    /// The patch without its assignment, by the op it goes by: a lone status change through the
    /// status op, a scheduled time on its own through reschedule / unschedule, anything else a
    /// field-level save. Err when it failed or couldn't start (it said so).
    async fn write_rest(
        &self,
        existing: &Task,
        w: &TaskWrite,
        shown: &TaskChange,
    ) -> Result<(), ()> {
        let ctx = &self.0;
        let id = existing.id.as_str();
        // A lone status change is an intent op (tasks.set_status); a check-off is the one edit
        // that waits on the device (offline, or behind an older write for its task). Done,
        // Won't do or Backlog leaves every queue (TV-D2): the same write takes it out of the
        // queues shown.
        if let (Some(op), true) = (&w.status, is_empty(&w.fields) && w.scheduled_at.is_none()) {
            let mut input = StatusInput::new(id, &op.status, Value::Object(change_fields(shown)));
            input.recurrence = op.recurrence.clone().flatten();
            input.position = op.position.clone();
            input.alongside = overlays(&w.alongside);
            input.forget_queue = w.queue.row_ids.clone();
            return match ctx.store.send_status(input).await {
                Ok(_) => Ok(()),
                Err(e) => {
                    ctx.failed(&e, "Something went wrong.");
                    Err(())
                }
            };
        }
        // A scheduled time on its own is an intent op (reschedule / unschedule, TV-P0).
        if let (None, Some(at), true) = (&w.status, &w.scheduled_at, is_empty(&w.fields)) {
            if existing.scheduled_at == *at {
                return Ok(());
            }
            if ctx.edit_blocked() {
                return Err(());
            }
            let write = ctx.store.begin(vec![task_patch(id, shown)]);
            let sent = match at {
                Some(at) => ctx.server.reschedule(&ctx.ws, id, at).await,
                None => ctx.server.unschedule(&ctx.ws, id).await,
            };
            return match sent {
                Ok(row) => {
                    write.settle(vec![(SyncTable::Tasks, vec![row])]);
                    Ok(())
                }
                Err(e) => {
                    write.fail();
                    ctx.failed(&e, "Something went wrong.");
                    Err(())
                }
            };
        }
        self.save_fields(id, w, shown).await
    }

    /// The field-level save (TV-D1): only the changed columns go; a move is one op that carries
    /// the subtasks (TV-D8) and answers every row it changed.
    async fn save_fields(&self, id: &str, w: &TaskWrite, shown: &TaskChange) -> Result<(), ()> {
        let ctx = &self.0;
        if is_empty(&w.columns) {
            return Ok(());
        }
        if ctx.edit_blocked() {
            return Err(());
        }
        let mut changes = vec![task_patch(id, shown)];
        changes.extend(overlays(&w.alongside));
        let write = ctx.store.begin(changes);
        let saved = if w.moving {
            ctx.server.op_update_task(&ctx.ws, id, &w.columns).await
        } else {
            ctx.server
                .update_task(&ctx.ws, id, &w.columns)
                .await
                .map(|r| vec![r])
        };
        match saved {
            Ok(rows) => {
                write.settle(vec![(SyncTable::Tasks, rows)]);
                ctx.forget_queue(&w.queue.row_ids);
                Ok(())
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Something went wrong.");
                Err(())
            }
        }
    }

    /// An Inbox task assigned and edited in one gesture ("Assign to Mike · in Bugs", 20a): the
    /// edit lands first, then the assignment, so a hand-over can't take the task away before the
    /// edit does. One settle for every row both answered.
    async fn edit_and_assign(&self, existing: &Task, w: &TaskWrite, assignee: Option<&str>) {
        let ctx = &self.0;
        let id = existing.id.as_str();
        let mut changes = vec![task_patch(id, &w.shown)];
        changes.extend(overlays(&w.alongside));
        let write = ctx.store.begin(changes);
        let mut edited: Vec<Value> = Vec::new();
        let result = async {
            edited = ctx.server.op_update_task(&ctx.ws, id, &w.columns).await?;
            ctx.server.assign(&ctx.ws, id, assignee).await
        }
        .await;
        match result {
            Ok(row) => {
                let mut rows: Vec<Value> = edited
                    .into_iter()
                    .filter(|r| r.get("id").and_then(Value::as_str) != Some(id))
                    .collect();
                rows.push(row.clone());
                write.settle(vec![(SyncTable::Tasks, rows)]);
                ctx.forget_queue(&w.queue.row_ids);
                self.forget_out_of_sight(existing, &row);
            }
            Err(e) => {
                // What already saved stays (its rows become the copy).
                if !edited.is_empty() {
                    ctx.store.answer(SyncTable::Tasks, edited);
                }
                write.fail();
                ctx.failed(&e, "Something went wrong.");
            }
        }
    }

    /// Someone else's unfiled task handed on into another Inbox (TV-D13, call 20) is out of my
    /// sight now: it and the steps that went with it leave the copy.
    fn forget_out_of_sight(&self, before: &Task, saved: &Value) {
        let ctx = &self.0;
        if let Ok(saved) = task_row_to_model(saved, &ctx.tz) {
            ctx.forget_tasks(&handed_out_of_sight(&saved, before, &ctx.plan_context()));
        }
    }

    async fn assign(&self, existing: &Task, assignee: Option<&str>) {
        let ctx = &self.0;
        let id = existing.id.as_str();
        if ctx.edit_blocked() {
            return;
        }
        let shown = TaskChange {
            assignee_id: Some(assignee.map(String::from)),
            ..TaskChange::default()
        };
        let write = ctx.store.begin(vec![task_patch(id, &shown)]);
        match ctx.server.assign(&ctx.ws, id, assignee).await {
            Ok(row) => {
                write.settle(vec![(SyncTable::Tasks, vec![row.clone()])]);
                self.forget_out_of_sight(existing, &row);
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Something went wrong.");
            }
        }
    }

    /// Edit one task (`write_task`, without its plan).
    pub async fn patch_task(&self, id: &str, patch: &TaskChange) {
        self.write_task(id, patch).await;
    }

    /// Delete a task: its subtasks move to the top level (the server does it in the same op), and
    /// "Task deleted" offers one Undo.
    pub async fn delete_task(&self, id: &str) {
        let ctx = &self.0;
        let Some(_) = ctx.find_live(id) else {
            ctx.archived_blocked(id);
            return;
        };
        if ctx.edit_blocked() || ctx.saving_blocked(id) {
            return;
        }
        // The children before the promotion: Undo re-attaches them.
        let children: Vec<Task> = ctx
            .live_tasks()
            .into_iter()
            .filter(|t| t.parent_id.as_deref() == Some(id))
            .collect();
        let lifted = TaskChange {
            parent_id: Some(None),
            ..TaskChange::default()
        };
        // A deleted task leaves every queue; Undo doesn't put it back (TV-D2).
        let snap = ctx.store.snapshot();
        let mine: Vec<_> = snap
            .queue
            .iter()
            .filter(|e| e.user_id == ctx.user_id)
            .cloned()
            .collect();
        let follow = queue_follow_of(id, None, &snap.queue, &mine);
        drop(snap);
        let mut changes = vec![Overlay::remove(SyncTable::Tasks, id)];
        changes.extend(children.iter().map(|c| task_patch(&c.id, &lifted)));
        changes.extend(overlays(&follow.changes));
        let write = ctx.store.begin(changes);
        match ctx.server.delete_task(&ctx.ws, id).await {
            Ok(row) => {
                write.settle(vec![(SyncTable::Tasks, vec![row])]);
                // Only the parent link changes in the copy: each subtask as the copy has it now,
                // so an edit that landed meanwhile stays.
                let promoted: Vec<Value> = children
                    .iter()
                    .filter_map(|c| ctx.find(&c.id))
                    .map(|now| {
                        task_to_row(&Task {
                            parent_id: None,
                            ..now
                        })
                    })
                    .collect();
                ctx.store.answer(SyncTable::Tasks, promoted);
                ctx.forget_queue(&follow.row_ids);
                let me = self.clone();
                let id = id.to_string();
                let kids: Vec<String> = children.iter().map(|c| c.id.clone()).collect();
                ctx.notifier.undo_toast(
                    "Task deleted",
                    Box::new(move || async move { me.undo_delete(&id, &kids).await }.boxed_local()),
                );
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Something went wrong.");
            }
        }
    }

    /// Delete's Undo: clear the stamp (unless it came back meanwhile) and re-attach each subtask
    /// still at the top level. Every step runs; a failure is said once.
    async fn undo_delete(&self, id: &str, kids: &[String]) {
        let ctx = &self.0;
        let mut rows = Vec::new();
        let mut failed = false;
        if ctx.find(id).is_none() {
            let back = TaskFieldPatch {
                deleted_at: Some(None),
                ..TaskFieldPatch::default()
            };
            match ctx.server.update_task(&ctx.ws, id, &back).await {
                Ok(row) => rows.push(row),
                Err(_) => failed = true,
            }
        }
        for kid in kids {
            let still_lifted = ctx.find(kid).is_some_and(|t| t.parent_id.is_none());
            if !still_lifted {
                continue;
            }
            let under = TaskFieldPatch {
                parent_id: Some(Some(id.to_string())),
                ..TaskFieldPatch::default()
            };
            match ctx.server.update_task(&ctx.ws, kid, &under).await {
                Ok(row) => rows.push(row),
                Err(_) => failed = true,
            }
        }
        if !rows.is_empty() {
            ctx.store.answer(SyncTable::Tasks, rows);
        }
        if failed {
            ctx.say_error("Couldn't restore the task.");
        }
    }

    /// Bring back a deleted task (the panel's Restore, TV-U13). Whether it came back.
    pub async fn restore_task(&self, id: &str) -> bool {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return false;
        }
        let back = TaskFieldPatch {
            deleted_at: Some(None),
            ..TaskFieldPatch::default()
        };
        match ctx.server.update_task(&ctx.ws, id, &back).await {
            Ok(row) => {
                ctx.store.answer(SyncTable::Tasks, vec![row]);
                ctx.say(Toast::info("Task restored"));
                true
            }
            Err(e) => {
                ctx.failed(&e, "Couldn’t restore the task.");
                false
            }
        }
    }

    /// A new subtask under `parent_id`, in the parent's project (one level, spec §11).
    pub async fn add_subtask(&self, parent_id: &str, title: &str) {
        let ctx = &self.0;
        let trimmed = title.trim();
        if trimmed.is_empty() {
            return;
        }
        // A parent on its way live; one waiting in the outbox takes the subtask behind it.
        if is_unsaved_task_id(parent_id) {
            ctx.say_error(STILL_SAVING);
            return;
        }
        let live = ctx.live_tasks();
        let Some(parent) = live.iter().find(|t| t.id == parent_id) else {
            ctx.archived_blocked(parent_id);
            return;
        };
        if parent
            .parent_id
            .as_ref()
            .is_some_and(|p| live.iter().any(|t| &t.id == p))
        {
            ctx.say_error("Subtasks are one level — this task is already a subtask.");
            return;
        }
        self.create_task(NewTaskInput {
            bucket_id: parent.bucket_id.clone(),
            title: trimmed.to_string(),
            parent_id: Some(parent_id.to_string()),
        })
        .await;
    }

    /// Attach a task under a parent, or detach it (None). One level both ways; the database's
    /// trigger is the backstop.
    pub async fn set_task_parent(&self, id: &str, parent_id: Option<&str>) {
        let ctx = &self.0;
        let live = ctx.live_tasks();
        let Some(existing) = live.iter().find(|t| t.id == id) else {
            ctx.archived_blocked(id);
            return;
        };
        if existing.parent_id.as_deref() == parent_id {
            return;
        }
        if let Some(next) = parent_id {
            if ctx.saving_blocked(id) || ctx.saving_blocked(next) || next == id {
                return;
            }
            let Some(parent) = live.iter().find(|t| t.id == next) else {
                return;
            };
            if parent
                .parent_id
                .as_ref()
                .is_some_and(|p| live.iter().any(|t| &t.id == p))
            {
                ctx.say_error("Subtasks are one level — that task is already a subtask.");
                return;
            }
            if live.iter().any(|t| t.parent_id.as_deref() == Some(id)) {
                ctx.say_error("Subtasks are one level — this task has subtasks of its own.");
                return;
            }
        }
        let change = TaskChange {
            parent_id: Some(parent_id.map(String::from)),
            ..TaskChange::default()
        };
        self.patch_task(id, &change).await;
    }

    /// Add a blocker → task edge, cycle-checked here (the database's trigger backstops).
    pub async fn add_blocker(&self, task_id: &str, blocker_id: &str) {
        let ctx = &self.0;
        if ctx.edit_blocked() || ctx.saving_blocked(task_id) || ctx.saving_blocked(blocker_id) {
            return;
        }
        if task_id == blocker_id {
            return;
        }
        let relations = ctx.store.snapshot().relations.clone();
        if relations
            .iter()
            .any(|r| r.blocker_task_id == blocker_id && r.blocked_task_id == task_id)
        {
            return;
        }
        let edges: Vec<(String, String)> = relations
            .iter()
            .map(|r| (r.blocker_task_id.clone(), r.blocked_task_id.clone()))
            .collect();
        if would_create_cycle(blocker_id, task_id, &edges) {
            ctx.say_error("That would create a cycle — these tasks already depend on each other.");
            return;
        }
        let shown = json!({
            "id": format!("tmp-{}", new_entry_id()), "workspace_id": ctx.ws,
            "blocker_task_id": blocker_id, "blocked_task_id": task_id,
            "created_at": "", "updated_at": "",
        });
        let write = ctx
            .store
            .begin(vec![Overlay::insert(SyncTable::Relations, shown)]);
        match ctx
            .server
            .create_relation(&ctx.ws, blocker_id, task_id)
            .await
        {
            Ok(row) => write.settle(vec![(SyncTable::Relations, vec![row])]),
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn't add the dependency.");
            }
        }
    }

    /// Remove the blocker → task edge (the dependency, not the task).
    pub async fn remove_blocker(&self, task_id: &str, blocker_id: &str) {
        let ctx = &self.0;
        let snap = ctx.store.snapshot();
        let Some(existing) = snap
            .relations
            .iter()
            .find(|r| r.blocker_task_id == blocker_id && r.blocked_task_id == task_id)
            .cloned()
        else {
            return;
        };
        if is_unsaved_task_id(&existing.id) {
            ctx.say_error("Still saving that dependency — try again in a moment.");
            return;
        }
        if ctx.edit_blocked() {
            return;
        }
        let write = ctx
            .store
            .begin(vec![Overlay::remove(SyncTable::Relations, &existing.id)]);
        match ctx.server.delete_relation(&ctx.ws, &existing.id).await {
            Ok(()) => {
                ctx.store.apply_live(
                    SyncTable::Relations,
                    LiveChange::Delete(existing.id.clone()),
                );
                write.settle(vec![]);
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Something went wrong.");
            }
        }
    }
}
