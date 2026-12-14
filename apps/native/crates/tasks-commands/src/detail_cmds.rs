//! The detail pane's repeat and relations writes (NT-52; `commands/schedule.ts` moveOccurrence,
//! `commands/activity.ts` addWaiting and removeWaiting): a repeat rule set or cleared, one
//! occurrence moved, a waiting mark added or removed. Each offers one Undo where the web app's does
//! or the change would be lost otherwise.
//!
//! The traps: the rule goes through the write plan (`write_task`, so "Still saving" holds);
//! the server computes the next occurrence; a removal is shown at once and forgotten once settled.

use futures::FutureExt;
use moduo_contracts::model::TaskWaitingEntry;
use moduo_contracts::task_rows::due_on_to_local_instant;
use moduo_contracts::vocab::TaskReminderKind;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::write_plan::WritePlan;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{new_entry_id, LiveChange, Overlay, ServerError, TasksServer};
use serde_json::{json, Value};

use crate::shared::task_patch;
use crate::{CommandServer, TaskCommands};

/// A detail pane op (`runtime.web.structure.ts` addWaiting and removeWaiting,
/// `runtime.web.tasks.ts` opMoveOccurrence): the rpc and its `p_*` arguments live here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DetailOp {
    WaitingAdd {
        task_id: String,
        id: String,
        label: String,
    },
    WaitingRemove {
        entry_id: String,
    },
    MoveOccurrence {
        task_id: String,
        due_on: String,
    },
}

impl DetailOp {
    pub fn rpc(&self, ws: &str) -> (&'static str, Value) {
        match self {
            DetailOp::WaitingAdd { task_id, id, label } => (
                "tasks_op_waiting_add",
                json!({ "p_workspace_id": ws, "p_task_id": task_id,
                        "p_entry": { "id": id, "kind": "text", "label": label } }),
            ),
            DetailOp::WaitingRemove { entry_id } => (
                "tasks_op_waiting_remove",
                json!({ "p_workspace_id": ws, "p_entry_id": entry_id }),
            ),
            DetailOp::MoveOccurrence { task_id, due_on } => (
                "tasks_op_move_occurrence",
                json!({ "p_workspace_id": ws, "p_task_id": task_id, "p_due_on": due_on,
                        "p_starts_at": null }),
            ),
        }
    }
}

/// An op's rows (one row or none read as a list).
fn rows(data: Value) -> Vec<Value> {
    match data {
        Value::Array(rows) => rows,
        Value::Null => Vec::new(),
        row => vec![row],
    }
}

/// An op's one row.
fn first(data: Value) -> Result<Value, ServerError> {
    match data {
        Value::Array(mut rows) if !rows.is_empty() => Ok(rows.swap_remove(0)),
        Value::Array(_) | Value::Null => Err(ServerError::Refused(
            "The operation returned nothing.".into(),
        )),
        row => Ok(row),
    }
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// The task's repeat rule, or None to stop repeating; Undo puts the rule back.
    pub async fn set_repeat(&self, id: &str, rule: Option<Value>) {
        let Some(before) = self.0.find(id) else {
            return;
        };
        let prior = before.recurrence.clone();
        if prior == rule {
            return;
        }
        let label = if rule.is_some() {
            "Repeat set"
        } else {
            "Repeat stopped"
        };
        let change = TaskChange {
            recurrence: Some(rule),
            ..TaskChange::default()
        };
        if !matches!(
            self.write_task(id, &change).await,
            Some(WritePlan::Write(_))
        ) {
            return;
        }
        let (me, id) = (self.clone(), id.to_string());
        self.0.notifier.undo_toast(
            label,
            Box::new(move || {
                async move {
                    let back = TaskChange {
                        recurrence: Some(prior),
                        ..TaskChange::default()
                    };
                    me.write_task(&id, &back).await;
                }
                .boxed_local()
            }),
        );
    }

    /// "Just this one": the occurrence's due day moves and the rule stays (the next cycle is back
    /// on the pattern). Shown at once; the server's row settles it; Undo moves it back.
    pub async fn move_occurrence(&self, id: &str, due_on: &str) {
        let ctx = &self.0;
        if ctx.edit_blocked() || ctx.saving_blocked(id) {
            return;
        }
        let Some(task) = ctx.find(id) else { return };
        if task.due_on.as_deref() == Some(due_on) {
            return;
        }
        let shown = TaskChange {
            due_on: Some(Some(due_on.to_string())),
            due_date: Some(due_on_to_local_instant(Some(due_on), &ctx.tz)),
            ..TaskChange::default()
        };
        let write = ctx.store.begin(vec![task_patch(id, &shown)]);
        match ctx
            .server
            .detail_op(
                &ctx.ws,
                DetailOp::MoveOccurrence {
                    task_id: id.into(),
                    due_on: due_on.into(),
                },
            )
            .await
            .and_then(first)
        {
            Ok(row) => {
                write.settle(vec![(SyncTable::Tasks, vec![row])]);
                let Some(prior) = task.due_on.clone() else {
                    return;
                };
                let (me, id) = (self.clone(), id.to_string());
                ctx.notifier.undo_toast(
                    "Moved this one",
                    Box::new(move || {
                        async move { me.move_occurrence(&id, &prior).await }.boxed_local()
                    }),
                );
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t move this one.");
            }
        }
    }

    /// Waiting on a typed note: shown at once, the server's rows settle it.
    pub async fn add_waiting(&self, task_id: &str, label: &str) {
        let ctx = &self.0;
        let label = label.trim();
        if label.is_empty() || ctx.edit_blocked() || ctx.saving_blocked(task_id) {
            return;
        }
        self.put_waiting(task_id, &new_entry_id(), label).await;
    }

    /// Hand off (Focus's W, `focus-view.tsx` handOff): the task waits on someone or something,
    /// with a check-back (one of my reminders) when one is given; one Undo takes both back.
    pub async fn hand_off(&self, task_id: &str, label: &str, check_back_at: Option<&str>) {
        let ctx = &self.0;
        let label = label.trim();
        if label.is_empty() || ctx.edit_blocked() || ctx.saving_blocked(task_id) {
            return;
        }
        let entry = new_entry_id();
        if !self.put_waiting(task_id, &entry, label).await {
            return;
        }
        if let Some(at) = check_back_at {
            self.add_reminder(task_id, TaskReminderKind::At, Some(at))
                .await;
        }
        let me = self.clone();
        let (task, at) = (task_id.to_string(), check_back_at.map(String::from));
        ctx.notifier.undo_toast(
            &format!("Waiting on {label} · In flight"),
            Box::new(move || {
                async move {
                    me.drop_waiting(&entry).await;
                    let Some(at) = at.and_then(|a| a.parse::<jiff::Timestamp>().ok()) else {
                        return;
                    };
                    let reminder =
                        me.0.store
                            .snapshot()
                            .reminders
                            .iter()
                            .find(|r| {
                                r.task_id == task
                                    && r.kind == TaskReminderKind::At
                                    && r.at
                                        .as_deref()
                                        .and_then(|a| a.parse::<jiff::Timestamp>().ok())
                                        == Some(at)
                            })
                            .map(|r| r.id.clone());
                    if let Some(id) = reminder {
                        me.remove_reminder(&id).await;
                    }
                }
                .boxed_local()
            }),
        );
    }

    async fn put_waiting(&self, task_id: &str, id: &str, label: &str) -> bool {
        let ctx = &self.0;
        let now = jiff::Timestamp::now().to_string();
        let shown = json!({
            "id": id, "workspace_id": ctx.ws, "task_id": task_id, "kind": "text", "ref": null,
            "label": label, "since": now, "created_by": ctx.user_id, "updated_at": now,
        });
        let write = ctx
            .store
            .begin(vec![Overlay::insert(SyncTable::Waiting, shown)]);
        match ctx
            .server
            .detail_op(
                &ctx.ws,
                DetailOp::WaitingAdd {
                    task_id: task_id.into(),
                    id: id.into(),
                    label: label.into(),
                },
            )
            .await
            .map(rows)
        {
            Ok(rows) => {
                write.settle(vec![(SyncTable::Waiting, rows)]);
                true
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t add it to Waiting on.");
                false
            }
        }
    }

    /// Remove a waiting mark; Undo puts it back (same id and words).
    pub async fn remove_waiting(&self, entry_id: &str) {
        let Some(entry) = self.drop_waiting(entry_id).await else {
            return;
        };
        let Some(label) = entry.label.clone() else {
            return;
        };
        let me = self.clone();
        self.0.notifier.undo_toast(
            "Removed from Waiting on",
            Box::new(move || {
                async move {
                    me.put_waiting(&entry.task_id, &entry.id, &label).await;
                }
                .boxed_local()
            }),
        );
    }

    /// A waiting mark gone, quietly: the entry it was, once the server took it.
    async fn drop_waiting(&self, entry_id: &str) -> Option<TaskWaitingEntry> {
        let ctx = &self.0;
        if ctx.edit_blocked() {
            return None;
        }
        let entry = ctx
            .store
            .snapshot()
            .waiting
            .iter()
            .find(|w| w.id == entry_id)
            .cloned()?;
        let write = ctx
            .store
            .begin(vec![Overlay::remove(SyncTable::Waiting, entry_id)]);
        match ctx
            .server
            .detail_op(
                &ctx.ws,
                DetailOp::WaitingRemove {
                    entry_id: entry_id.into(),
                },
            )
            .await
            .map(rows)
        {
            Ok(rows) => {
                ctx.store
                    .apply_live(SyncTable::Waiting, LiveChange::Delete(entry_id.into()));
                write.settle(vec![(SyncTable::Waiting, rows)]);
                Some(entry)
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn’t remove it from Waiting on.");
                None
            }
        }
    }
}
