//! A drop's write and its Undo (`task.ts` `saveTaskWrite`, `dropTask`; `dnd/drop-write.ts`
//! `undoWrite`). Every surface that drops a task (the List, the Board, the rail, the move keys)
//! turns its gesture into one `BulkWrite`; this saves it and offers one Undo.
//!
//! The traps this file exists for:
//!   - **In order, per task.** A drop shows at once, then joins its task's chain: a reorder made
//!     while an earlier drop of the card waits its turn lands after it, never first (HV-15 509-2),
//!     and the status part waits behind any older check-off still on its way (MOD-561).
//!   - **Undo compares the exact `key|statusId`**, not just the category: a teammate's move to
//!     another status of the same category is a newer change Undo keeps (`tasks-ui.md`).
//!   - **Undo never overwrites a newer change**, and says so.

use std::collections::HashMap;

use futures::FutureExt;
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::task_row_to_model;
use moduo_tasks_core::positions::end_position;
use moduo_tasks_core::statuses::status_key_of;
use moduo_tasks_core::write_plan::{patch_of_write, plan_task_write, BulkWrite, WritePlan};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{ServerError, StatusOp, TasksServer};
use serde_json::Value;

use crate::shared::{overlays, status_exact};
use crate::{CommandServer, TaskCommands, Toast};

/// Undo's write, and the fields it left alone because they changed again since.
#[derive(Clone, Debug, PartialEq)]
pub struct UndoWrite {
    pub write: Option<BulkWrite>,
    pub kept: Vec<&'static str>,
}

/// The fields a drop can change, in the order Undo checks them.
const DROP_FIELDS: [&str; 8] = [
    "parent_id",
    "bucket_id",
    "position",
    "priority",
    "section_id",
    "team_id",
    "status",
    "assignee_id",
];

fn written(w: &BulkWrite, field: &str) -> bool {
    match field {
        "parent_id" => w.parent_id.is_some(),
        "bucket_id" => w.bucket_id.is_some(),
        "position" => w.position.is_some(),
        "priority" => w.priority.is_some(),
        "section_id" => w.section_id.is_some(),
        "team_id" => w.team_id.is_some(),
        "status" => w.status.is_some(),
        _ => w.assignee_id.is_some(),
    }
}

/// A field as compared: a status by its exact `key|statusId`.
fn exact(t: &Task, field: &str) -> Option<String> {
    match field {
        "parent_id" => t.parent_id.clone(),
        "bucket_id" => Some(t.bucket_id.clone()),
        "position" => Some(t.position.clone()),
        "priority" => t.priority.map(|p| p.as_str().to_string()),
        "section_id" => t.section_id.clone().flatten(),
        "team_id" => t.team_id.clone().flatten(),
        "status" => Some(status_exact(t)),
        _ => t.assignee_id.clone(),
    }
}

fn revert(out: &mut BulkWrite, before: &Task, field: &str) {
    match field {
        "parent_id" => out.parent_id = Some(before.parent_id.clone()),
        "bucket_id" => out.bucket_id = Some(before.bucket_id.clone()),
        "position" => out.position = Some(before.position.clone()),
        "priority" => out.priority = Some(before.priority),
        "section_id" => out.section_id = Some(before.section_id.clone().flatten()),
        "team_id" => out.team_id = Some(before.team_id.clone().flatten()),
        "status" => {
            out.status = Some(status_key_of(before));
            // By id, so its project's own name comes back too.
            out.status_id = before.status_id.clone().filter(|s| !s.is_empty());
        }
        _ => out.assignee_id = Some(before.assignee_id.clone()),
    }
}

/// Each field the drop changed goes back, unless it changed again since (`undoWrite`). `write`
/// is the one that was saved; `after` the row it saved; `current` the row now.
pub fn undo_write(write: &BulkWrite, before: &Task, after: &Task, current: &Task) -> UndoWrite {
    let mut out = BulkWrite {
        task_id: write.task_id.clone(),
        ..BulkWrite::default()
    };
    let mut kept = Vec::new();
    let mut any = false;
    for field in DROP_FIELDS {
        if !written(write, field) {
            continue;
        }
        if exact(current, field) != exact(after, field) {
            kept.push(field);
            continue;
        }
        if exact(before, field) == exact(current, field) {
            continue;
        }
        revert(&mut out, before, field);
        any = true;
    }
    UndoWrite {
        write: any.then_some(out),
        kept,
    }
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Save one task's drop: shown at once, then sent in order after the task's earlier drop,
    /// each part after the one before landed (fields, the status op with the place, the assign
    /// op). The saved row, or None when anything failed (it said so). `recurrence` replaces the
    /// advance a status change would make (Undo puts the rule back).
    pub async fn save_task_write(
        &self,
        write: &BulkWrite,
        recurrence: Option<Option<Value>>,
    ) -> Option<Task> {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return None;
        }
        let id = write.task_id.clone();
        let existing = ctx.find(&id)?;
        let mut change = patch_of_write(write);
        if write.status.is_some() && recurrence.is_some() {
            change.recurrence = recurrence;
        }
        let plan = plan_task_write(&existing, &change, &ctx.plan_context());
        let w = match plan {
            WritePlan::Refused {
                reason,
                project_name,
            } => {
                ctx.say_refused(reason, project_name.as_deref());
                return None;
            }
            WritePlan::Noop => return None,
            WritePlan::Write(w) => w,
        };
        let has_fields = w.fields != Default::default();
        // A status part waits behind a capture still saving; a field or assign op can't.
        if (has_fields || w.assignee_id.is_some()) && ctx.saving_blocked(&id) {
            return None;
        }
        let shown = ctx.store.begin(overlays(&w.overlay));
        let chain = ctx.chain(&id);
        let turn = chain.lock().await;
        let mut saved: Vec<Value> = Vec::new();
        let result: Result<(), ServerError> = async {
            if has_fields {
                if w.moving {
                    saved.extend(ctx.server.op_update_task(&ctx.ws, &id, &w.fields).await?);
                } else {
                    saved.push(ctx.server.update_task(&ctx.ws, &id, &w.fields).await?);
                }
            }
            if let Some(status) = &w.status {
                let op = StatusOp {
                    task_id: id.clone(),
                    status: status.status.clone(),
                    recurrence: status.recurrence.clone().flatten(),
                    position: status.position.clone(),
                };
                let store = &ctx.store;
                saved.push(
                    store
                        .send_status_in_turn(&id, || store.server().set_status(&ctx.ws, &op))
                        .await?,
                );
            }
            if let Some(assignee) = &w.assignee_id {
                saved.push(ctx.server.assign(&ctx.ws, &id, assignee.as_deref()).await?);
            }
            Ok(())
        }
        .await;
        drop(turn);
        ctx.release_chain(&id, chain);
        match result {
            Ok(()) => {
                // The last answer for a row is the newest.
                let mut by_id: HashMap<String, Value> = HashMap::new();
                for row in saved {
                    let key = row
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    by_id.insert(key, row);
                }
                let mine = by_id.get(&id).cloned();
                shown.settle(vec![(SyncTable::Tasks, by_id.into_values().collect())]);
                ctx.forget_queue(&w.queue.row_ids);
                if let Some(next) = &w.follow_ups.next_occurrence {
                    ctx.say(Toast::info(format!("Done — next: {next}")));
                }
                mine.and_then(|row| task_row_to_model(&row, &ctx.tz).ok())
            }
            Err(e) => {
                // What already saved stays; the rest shows the server's again.
                if !saved.is_empty() {
                    ctx.store.answer(SyncTable::Tasks, saved);
                }
                shown.fail();
                ctx.failed(&e, "Something went wrong.");
                None
            }
        }
    }

    /// A drop, or a move key (TV-U4): save it, and once the server took all of it, say `label`
    /// with one Undo. A move into another project that didn't place the task sends it to that
    /// project's end. Whether the drop saved; a failed one offers no Undo.
    pub async fn drop_task(&self, write: &BulkWrite, label: &str) -> bool {
        let ctx = &self.0;
        let Some(before) = ctx.find(&write.task_id) else {
            return false;
        };
        let mut saving = write.clone();
        if let Some(bucket) = write.bucket_id.as_ref().filter(|b| **b != before.bucket_id) {
            if write.position.is_none() {
                let live = ctx.live_tasks();
                let moving = |t: &Task| {
                    t.id == write.task_id || t.parent_id.as_deref() == Some(write.task_id.as_str())
                };
                saving.position = Some(end_position(
                    live.iter()
                        .filter(|t| &t.bucket_id == bucket && !moving(t))
                        .map(|t| t.position.as_str()),
                ));
            }
        }
        let Some(after) = self.save_task_write(&saving, None).await else {
            return false;
        };
        // Call 87: a drop into Done finishes the open subtasks too, under the drop's Undo.
        let finished = if ctx.can_edit.get()
            && after.category() == moduo_contracts::vocab::TaskStatusCategory::Done
            && !before.category().is_closed()
        {
            self.finish_open_subtasks(&before).await
        } else {
            None
        };
        let said = match &finished {
            Some(f) if f.count == 1 => format!("{label} · also 1 subtask"),
            Some(f) => format!("{label} · also {} subtasks", f.count),
            None => label.to_string(),
        };
        let me = self.clone();
        ctx.notifier.undo_toast(
            &said,
            Box::new(move || {
                async move { me.undo_drop(saving, before, after, finished).await }.boxed_local()
            }),
        );
        true
    }

    async fn undo_drop(
        &self,
        saving: BulkWrite,
        before: Task,
        after: Task,
        finished: Option<crate::Finished>,
    ) {
        let ctx = &self.0;
        if let Some(f) = finished {
            (f.undo)().await;
        }
        let title = format!(
            "“{}”",
            if before.title.is_empty() {
                "Untitled"
            } else {
                &before.title
            }
        );
        let Some(current) = ctx.find(&saving.task_id).filter(|t| t.deleted_at.is_none()) else {
            ctx.say(Toast::info(format!(
                "{title} is gone, so there’s nothing to undo."
            )));
            return;
        };
        let undo = undo_write(&saving, &before, &after, &current);
        let kept_note = |kept: &[&str]| {
            if !kept.is_empty() {
                ctx.say(Toast::info(format!("Undo kept a newer change to {title}.")));
            }
        };
        let Some(back) = undo.write else {
            kept_note(&undo.kept);
            return;
        };
        // A status going back takes its repeat rule back too, unless the rule was edited since.
        let recurrence = back.status.map(|_| {
            if current.recurrence == after.recurrence {
                before.recurrence.clone()
            } else {
                current.recurrence.clone()
            }
        });
        if self.save_task_write(&back, recurrence).await.is_some() {
            kept_note(&undo.kept);
        }
    }
}
