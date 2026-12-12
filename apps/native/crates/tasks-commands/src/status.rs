//! A task's status (`status.ts`, TV-D9): set one, toggle and mark done, archive, and finish the
//! open subtasks with a check-off (call 87) under one Undo. Editing the status sets themselves comes
//! with the projects block.
//!
//! The traps this file exists for:
//!   - **A refused write finishes nothing**: the subtasks follow only a write that started into
//!     Done from an open status (the plan's `finish_open_subtasks`).
//!   - **A repeating parent keeps its subtasks open** (TV-D12 resets them per cycle), and a
//!     subtask has none of its own (`subtasks_to_finish`).
//!   - **Undo puts back only what is still done**: each row is read when Undo runs.

use std::sync::Arc;

use futures::future::LocalBoxFuture;
use futures::FutureExt;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::check_off::subtasks_to_finish;
use moduo_tasks_core::statuses::{status_set_for, StatusTarget};
use moduo_tasks_core::write_plan::WritePlan;
use moduo_tasks_store::store::TasksServer;

use crate::shared::{status_back, status_exact};
use crate::{CommandServer, TaskCommands};

/// How many open subtasks a check-off finished, and the Undo that puts them back.
pub struct Finished {
    pub count: usize,
    pub undo: Box<dyn FnOnce() -> LocalBoxFuture<'static, ()>>,
}

fn status(s: TaskStatus) -> TaskChange {
    TaskChange {
        status: Some(s),
        ..TaskChange::default()
    }
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    /// Finishing a task finishes its open subtasks too (call 87). None when there's nothing to
    /// finish.
    pub async fn finish_open_subtasks(&self, before: &Task) -> Option<Finished> {
        let open = subtasks_to_finish(before, &self.0.all_tasks());
        if open.is_empty() {
            return None;
        }
        // Each with its status right after the check-off: Undo puts back only what still shows it.
        let mut finished = Vec::new();
        for subtask in open {
            self.patch_task(&subtask.id, &status(TaskStatus::Done))
                .await;
            let after = self.0.find(&subtask.id).map(|t| status_exact(&t));
            finished.push((subtask, after));
        }
        let me = self.clone();
        let count = finished.len();
        Some(Finished {
            count,
            undo: Box::new(move || {
                async move {
                    for (subtask, after) in &finished {
                        if me.still_shows(&subtask.id, after.as_deref()) {
                            me.patch_task(&subtask.id, &status_back(subtask)).await;
                        }
                    }
                }
                .boxed_local()
            }),
        })
    }

    /// "Done · also 2 subtasks" with one Undo for the parent and its subtasks.
    fn say_finished_with(&self, before: &Arc<Task>, after: Option<String>, finished: Finished) {
        let label = if finished.count == 1 {
            "Done · also 1 subtask".to_string()
        } else {
            format!("Done · also {} subtasks", finished.count)
        };
        let me = self.clone();
        let before = before.clone();
        self.0.notifier.undo_toast(
            &label,
            Box::new(move || {
                async move {
                    (finished.undo)().await;
                    if me.still_shows(&before.id, after.as_deref()) {
                        me.patch_task(&before.id, &status_back(&before)).await;
                    }
                }
                .boxed_local()
            }),
        );
    }

    /// After a status write: one that started into Done from an open status finishes the open
    /// subtasks and says so with one Undo.
    async fn finish_with(&self, before: &Arc<Task>, plan: Option<WritePlan>) {
        let Some(WritePlan::Write(w)) = plan else {
            return;
        };
        if !w.follow_ups.finish_open_subtasks {
            return;
        }
        let after = self.0.find(&before.id).map(|t| status_exact(&t));
        if let Some(finished) = self.finish_open_subtasks(before).await {
            self.say_finished_with(before, after, finished);
        }
    }

    /// Whether a task still shows the exact status (`key|statusId`) a write left it in: a move
    /// since, even to another status of the same category, is a newer change Undo keeps.
    fn still_shows(&self, id: &str, after: Option<&str>) -> bool {
        let Some(after) = after else {
            return false;
        };
        self.0
            .find(id)
            .is_some_and(|now| status_exact(&now) == after)
    }

    /// Set a task's status: one of its project's statuses by id, or a category (the project's
    /// first of it, unless the task is already in that category).
    pub async fn set_task_status(&self, id: &str, target: StatusTarget) {
        let ctx = &self.0;
        let Some(existing) = ctx.find(id) else {
            return;
        };
        let change = match &target {
            StatusTarget::StatusId(sid) => {
                let snap = ctx.store.snapshot();
                let bucket = snap
                    .buckets
                    .iter()
                    .chain(snap.archived_buckets.iter())
                    .find(|b| b.id == existing.bucket_id)
                    .map(|b| (b.id.as_str(), b.is_system));
                let set = status_set_for(&snap.statuses, bucket);
                let Some(s) = set.iter().find(|s| &s.id == sid) else {
                    return;
                };
                if existing.status_id.as_deref() == Some(sid.as_str()) {
                    return;
                }
                TaskChange {
                    status_id: Some(Some(s.id.clone())),
                    status_category: Some(Some(s.category)),
                    status: Some(s.category.legacy_status()),
                    ..TaskChange::default()
                }
            }
            StatusTarget::Category(category) => {
                if existing.category() == *category {
                    return;
                }
                TaskChange {
                    status_category: Some(Some(*category)),
                    status: Some(category.legacy_status()),
                    ..TaskChange::default()
                }
            }
        };
        let plan = self.write_task(id, &change).await;
        self.finish_with(&existing, plan).await;
    }

    pub async fn toggle_done(&self, task: &Task) {
        // The store's row now, not the caller's (it may be a render behind).
        let before = self
            .0
            .find(&task.id)
            .unwrap_or_else(|| Arc::new(task.to_owned_row()));
        let next = if before.status == TaskStatus::Done {
            TaskStatus::Todo
        } else {
            TaskStatus::Done
        };
        let plan = self.write_task(&task.id, &status(next)).await;
        self.finish_with(&before, plan).await;
    }

    pub async fn mark_done(&self, id: &str) {
        let before = self.0.find(id);
        let plan = self.write_task(id, &status(TaskStatus::Done)).await;
        if let Some(before) = before {
            self.finish_with(&before, plan).await;
        }
    }

    /// Archive a task: terminal, out of the open lists (drift triage).
    pub async fn archive_task(&self, id: &str) {
        self.patch_task(id, &status(TaskStatus::Archived)).await;
    }
}
