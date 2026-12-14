//! The bulk writes (`bulk-write.ts`, `bulk.ts`; tasks-v3 §4, TV-U12): a selection's change as one store
//! write and one Undo. Every task still goes through its own server op (which checks that person
//! may edit that task), so a partly refused batch keeps what saved and says "3 of 4 changed".
//!
//! The traps this file exists for:
//!   - **Never stop at the first refusal** (`tasks-ui.md`): each task's work catches its own failure,
//!     collects it and the rest go on; one toast says what saved and why the rest didn't.
//!   - **A capture still saving takes no live write**: it's left out ("It’s still saving."); only a
//!     lone status part waits behind it on the device (`send_status_in_turn`).
//!   - **Undo is offered once**, puts back only what is still in the changed state, and its own
//!     write offers no second Undo.

use std::sync::Arc;

use std::collections::HashMap;

use futures::FutureExt;
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::task_row_to_model;
use moduo_tasks_core::bulk::{bulk_result_text, due_day_of, tasks_word, BulkRefusal};
use moduo_tasks_core::write_plan::{
    patch_of_write, plan_task_write, BulkWrite, WritePlan, WriteRefusal,
};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Overlay, ServerError, StatusOp, TasksServer};
use serde_json::Value;

use crate::drop::undo_write;
use crate::shared::{overlays, NO_EDIT};
use crate::{CommandServer, TaskCommands, Toast};

/// What a selection's write says and offers.
pub struct BulkWriteOptions {
    /// What the toast says once `main` selected tasks and `followers` brought along changed.
    pub label: Box<dyn Fn(usize, usize) -> String>,
    /// Tasks the change brought along (a finished parent's subtasks): counted apart, never named.
    pub followers: Vec<String>,
    /// False for Undo's own write: no second Undo, and quiet unless something was refused.
    pub undoable: bool,
}

impl BulkWriteOptions {
    pub fn new(label: impl Fn(usize, usize) -> String + 'static) -> Self {
        Self {
            label: Box::new(label),
            followers: Vec::new(),
            undoable: true,
        }
    }

    pub fn with_followers(mut self, followers: Vec<String>) -> Self {
        self.followers = followers;
        self
    }
}

const STILL_SAVING_WHY: &str = "It’s still saving.";
const CUT_OFF: &str = "The connection went before the rest saved.";

fn refused_why(reason: WriteRefusal) -> Option<&'static str> {
    match reason {
        WriteRefusal::NoEdit => Some(NO_EDIT),
        WriteRefusal::Deleted => None,
        WriteRefusal::StillSaving => Some(STILL_SAVING_WHY),
        WriteRefusal::Archived => Some("Its project is archived."),
    }
}

fn message_of(e: &ServerError) -> String {
    match e {
        ServerError::Network => CUT_OFF.into(),
        ServerError::Refused(why) if !why.is_empty() => why.clone(),
        ServerError::Refused(_) => "Something went wrong.".into(),
    }
}

/// One task that saved, whole or in part: what Undo needs.
#[derive(Clone)]
struct Landed {
    write: BulkWrite,
    before: Arc<Task>,
    after: Arc<Task>,
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Save one write per task as one store write: every row shows the change at once; each
    /// task's ops go to the server (fields, the status op, the assignee, in that order); the rows
    /// that saved settle, the refused ones show the server's again; then one toast with one Undo.
    /// The ids that changed.
    pub async fn bulk_write(&self, writes: &[BulkWrite], opts: BulkWriteOptions) -> Vec<String> {
        let ctx = &self.0;
        if writes.is_empty() || ctx.edit_blocked() {
            return Vec::new();
        }
        let plan_ctx = ctx.plan_context();
        let mut refused: Vec<(String, BulkRefusal)> = Vec::new();
        let mut planned = Vec::new();
        for write in writes {
            let Some(before) = ctx.find(&write.task_id) else {
                continue;
            };
            let w = match plan_task_write(&before, &patch_of_write(write), &plan_ctx) {
                WritePlan::Noop => continue,
                WritePlan::Refused { reason, .. } => {
                    if let Some(why) = refused_why(reason) {
                        refused.push((write.task_id.clone(), refusal(&before, why, false)));
                    }
                    continue;
                }
                WritePlan::Write(w) => w,
            };
            let status_only = w.status.is_some()
                && w.fields == Default::default()
                && w.assignee_id.is_none()
                && w.scheduled_at.is_none()
                && w.occurrence_on.is_none();
            if !status_only && ctx.still_saving(&write.task_id) {
                refused.push((
                    write.task_id.clone(),
                    refusal(&before, STILL_SAVING_WHY, false),
                ));
                continue;
            }
            if w.occurrence_on.is_some() {
                let why = "Moving one occurrence isn’t available here yet.";
                refused.push((write.task_id.clone(), refusal(&before, why, false)));
                continue;
            }
            planned.push((write.clone(), before, w));
        }
        let mut changes: Vec<Overlay> = Vec::new();
        for (_, _, w) in &planned {
            changes.extend(overlays(&w.overlay));
        }
        let shown = (!planned.is_empty()).then(|| ctx.store.begin(changes));
        let mut saved: HashMap<String, Value> = HashMap::new();
        let mut landed: Vec<Landed> = Vec::new();
        let mut changed_ids: Vec<String> = Vec::new();
        let mut offline = false;
        let mut unsent = 0usize;
        let mut forget: Vec<String> = Vec::new();
        for (write, before, w) in &planned {
            let id = write.task_id.clone();
            if offline {
                if !opts.followers.contains(&id) {
                    unsent += 1;
                }
                continue;
            }
            let chain = ctx.chain(&id);
            let turn = chain.lock().await;
            let mut rows: Vec<Value> = Vec::new();
            let mut part = false;
            let result: Result<(), ServerError> = async {
                if w.fields != Default::default() {
                    if w.moving {
                        rows.extend(ctx.server.op_update_task(&ctx.ws, &id, &w.fields).await?);
                    } else {
                        rows.push(ctx.server.update_task(&ctx.ws, &id, &w.fields).await?);
                    }
                    part = true;
                }
                if let Some(at) = &w.scheduled_at {
                    rows.push(match at {
                        Some(at) => ctx.server.reschedule(&ctx.ws, &id, at).await?,
                        None => ctx.server.unschedule(&ctx.ws, &id).await?,
                    });
                    part = true;
                }
                if let Some(status) = &w.status {
                    let op = StatusOp {
                        task_id: id.clone(),
                        status: status.status.clone(),
                        recurrence: status.recurrence.clone().flatten(),
                        position: status.position.clone(),
                    };
                    let store = &ctx.store;
                    rows.push(
                        store
                            .send_status_in_turn(&id, || store.server().set_status(&ctx.ws, &op))
                            .await?,
                    );
                    part = true;
                }
                if let Some(assignee) = &w.assignee_id {
                    rows.push(ctx.server.assign(&ctx.ws, &id, assignee.as_deref()).await?);
                }
                Ok(())
            }
            .await;
            drop(turn);
            ctx.release_chain(&id, chain);
            for row in &rows {
                let key = row
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                saved.insert(key, row.clone());
            }
            let after = rows
                .iter()
                .rev()
                .find(|r| r.get("id").and_then(Value::as_str) == Some(id.as_str()))
                .and_then(|r| task_row_to_model(r, &ctx.tz).ok());
            match result {
                Ok(()) => {
                    changed_ids.push(id.clone());
                    forget.extend(w.queue.row_ids.iter().cloned());
                    if let Some(after) = after {
                        landed.push(Landed {
                            write: write.clone(),
                            before: before.clone(),
                            after: Arc::new(after),
                        });
                    }
                }
                Err(e) => {
                    if matches!(e, ServerError::Network) {
                        offline = true;
                        ctx.store.went_offline();
                        if !part {
                            if !opts.followers.contains(&id) {
                                unsent += 1;
                            }
                            continue;
                        }
                    }
                    if part {
                        if let Some(after) = after {
                            landed.push(Landed {
                                write: write.clone(),
                                before: before.clone(),
                                after: Arc::new(after),
                            });
                        }
                    }
                    refused.push((id.clone(), refusal(before, &message_of(&e), part)));
                }
            }
        }
        if let Some(shown) = shown {
            shown.settle(vec![(SyncTable::Tasks, saved.into_values().collect())]);
        }
        ctx.forget_queue(&forget);
        if offline {
            ctx.say_offline();
        }

        let main_changed = changed_ids
            .iter()
            .filter(|id| !opts.followers.contains(id))
            .count();
        let followers_changed = changed_ids.len() - main_changed;
        let main_refused: Vec<BulkRefusal> = refused
            .iter()
            .filter(|(id, _)| !opts.followers.contains(id))
            .map(|(_, r)| r.clone())
            .collect();
        let mut text = bulk_result_text(
            &(opts.label)(main_changed, followers_changed),
            main_changed,
            main_changed + main_refused.len(),
            &main_refused,
        );
        if unsent > 0 && text.description.is_none() {
            text.description = Some(format!(
                "{} waiting for the connection weren’t sent.",
                tasks_word(unsent)
            ));
        }
        let toast = |t: Toast| match &text.description {
            Some(d) => t.with_description(d),
            None => t,
        };
        if landed.is_empty() {
            if !main_refused.is_empty() {
                ctx.say(toast(Toast::error(&text.title)));
            }
            return changed_ids;
        }
        if !opts.undoable {
            if !main_refused.is_empty() {
                ctx.say(toast(Toast::info(&text.title)));
            }
            return changed_ids;
        }
        let me = self.clone();
        let label = match &text.description {
            Some(d) => format!("{} — {d}", text.title),
            None => text.title.clone(),
        };
        ctx.notifier.undo_toast(
            &label,
            Box::new(move || async move { me.undo_bulk(landed).await }.boxed_local()),
        );
        changed_ids
    }

    /// A selection's Undo: what each task changed goes back, unless it changed since.
    async fn undo_bulk(&self, landed: Vec<Landed>) {
        let ctx = &self.0;
        let mut reverse = Vec::new();
        let mut kept = 0usize;
        for p in landed {
            let Some(current) = ctx
                .find(&p.write.task_id)
                .filter(|t| t.deleted_at.is_none())
            else {
                continue;
            };
            let mut back = BulkWrite {
                task_id: p.write.task_id.clone(),
                ..BulkWrite::default()
            };
            let drop = undo_write(&p.write, &p.before, &p.after, &current);
            let mut kept_here = !drop.kept.is_empty();
            if let Some(w) = drop.write {
                back = w;
            }
            let tz_now = jiff::Timestamp::now().to_zoned_datetime(ctx.tz.clone());
            if p.write.due_date.is_some() {
                let day = due_day_of(&current, &tz_now);
                if day != due_day_of(&p.after, &tz_now) {
                    kept_here = true;
                } else if day != due_day_of(&p.before, &tz_now) {
                    back.due_date = Some(p.before.due_date.clone());
                }
            }
            if p.write.recurrence.is_some() && p.write.status.is_none() {
                if current.recurrence == p.after.recurrence {
                    back.recurrence = Some(p.before.recurrence.clone());
                } else {
                    kept_here = true;
                }
            }
            if back.status.is_some() {
                // A status going back takes its repeat rule back too, unless edited since.
                back.recurrence = Some(if current.recurrence == p.after.recurrence {
                    p.before.recurrence.clone()
                } else {
                    current.recurrence.clone()
                });
            }
            if kept_here {
                kept += 1;
            }
            if back
                != (BulkWrite {
                    task_id: back.task_id.clone(),
                    ..BulkWrite::default()
                })
            {
                reverse.push(back);
            }
        }
        if kept > 0 {
            ctx.say(Toast::info(format!(
                "Undo kept a newer change to {}.",
                tasks_word(kept)
            )));
        }
        if reverse.is_empty() {
            return;
        }
        let opts = BulkWriteOptions {
            label: Box::new(|_, _| "Undone".into()),
            followers: Vec::new(),
            undoable: false,
        };
        self.bulk_write(&reverse, opts).await;
    }

    /// Delete a selection: each task through its own op; a capture still saving is left out. One
    /// toast; Undo restores the ones that went.
    pub async fn bulk_delete(&self, ids: &[String]) -> Vec<String> {
        let ctx = &self.0;
        if ids.is_empty() || ctx.edit_blocked() {
            return Vec::new();
        }
        let mut refused: Vec<BulkRefusal> = Vec::new();
        let mut going: Vec<Arc<Task>> = Vec::new();
        for id in ids {
            let Some(t) = ctx.find_live(id) else {
                continue;
            };
            if ctx.still_saving(id) {
                refused.push(refusal(&t, STILL_SAVING_WHY, false));
                continue;
            }
            going.push(t);
        }
        let shown = ctx.store.begin(
            going
                .iter()
                .map(|t| Overlay::remove(SyncTable::Tasks, &t.id))
                .collect(),
        );
        let mut rows = Vec::new();
        let mut deleted: Vec<String> = Vec::new();
        for t in &going {
            match ctx.server.delete_task(&ctx.ws, &t.id).await {
                Ok(row) => {
                    rows.push(row);
                    deleted.push(t.id.clone());
                }
                Err(e) => {
                    if matches!(e, ServerError::Network) {
                        ctx.store.went_offline();
                    }
                    refused.push(refusal(t, &message_of(&e), false));
                }
            }
        }
        shown.settle(vec![(SyncTable::Tasks, rows)]);
        let label = format!("Deleted {}", tasks_word(deleted.len()));
        let text = bulk_result_text(
            &label,
            deleted.len(),
            deleted.len() + refused.len(),
            &refused,
        );
        let said = match &text.description {
            Some(d) => format!("{} — {d}", text.title),
            None => text.title.clone(),
        };
        if deleted.is_empty() {
            if !refused.is_empty() {
                ctx.say(
                    Toast::error(&text.title)
                        .with_description(text.description.unwrap_or_default()),
                );
            }
            return deleted;
        }
        let me = self.clone();
        let back = deleted.clone();
        ctx.notifier.undo_toast(
            &said,
            Box::new(move || {
                async move {
                    for id in back {
                        me.restore_task(&id).await;
                    }
                }
                .boxed_local()
            }),
        );
        deleted
    }
}

fn refusal(task: &Task, message: &str, partial: bool) -> BulkRefusal {
    BulkRefusal {
        title: task.title.clone(),
        message: message.to_string(),
        partial,
    }
}
