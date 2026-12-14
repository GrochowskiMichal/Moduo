//! Check-off with subtasks and its Undo (`check-off.ts`, `home.ts` `subtasksToFinish`, call 87).
//!
//! The trap: finishing a task finishes its open subtasks too, and one Undo puts each back to the
//! status it had (by id when it had one), only while it is still done: a later change wins.
//! TypeScript sends the subtasks together and settles them all; here they go one after another,
//! with the same outcome.

use std::sync::Arc;

use std::collections::HashSet;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatusCategory;

use crate::statuses::StatusFields;

/// One status write, as the store's `sendStatus` takes it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StatusWrite {
    pub task_id: String,
    /// The word the op is sent: a category word or a status id.
    pub status: String,
    pub fields: StatusFields,
}

/// Where status writes go (the workspace store).
pub trait StatusSender {
    fn send_status(&mut self, write: StatusWrite) -> Result<(), String>;
}

/// The subtasks a finishing parent takes along (`subtasksToFinish`).
pub fn subtasks_to_finish(parent: &Task, tasks: &[Arc<Task>]) -> Vec<Arc<Task>> {
    if parent.parent_id.as_deref().is_some_and(|p| !p.is_empty()) || parent.recurrence.is_some() {
        return Vec::new();
    }
    if parent.category().is_closed() {
        return Vec::new();
    }
    tasks
        .iter()
        .filter(|t| {
            t.parent_id.as_deref() == Some(parent.id.as_str())
                && t.deleted_at.is_none()
                && !crate::is_unsaved_task_id(&t.id)
                && !t.category().is_closed()
        })
        .cloned()
        .collect()
}

fn done_write(task: &Task) -> StatusWrite {
    StatusWrite {
        task_id: task.id.clone(),
        status: TaskStatusCategory::Done.status_word().to_string(),
        fields: StatusFields {
            status: TaskStatusCategory::Done.legacy_status(),
            status_id: None,
            status_category: TaskStatusCategory::Done,
        },
    }
}

/// What an Undo writes: the task's own status back (`statusBackWrite`).
pub fn status_back_write(before: &Task) -> StatusWrite {
    let category = before.category();
    let id = before.status_id.clone().filter(|s| !s.is_empty());
    StatusWrite {
        task_id: before.id.clone(),
        status: id
            .clone()
            .unwrap_or_else(|| category.status_word().to_string()),
        fields: StatusFields {
            status: category.legacy_status(),
            status_id: id,
            status_category: category,
        },
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct CheckOff {
    /// The subtasks finished along with it (as they were before).
    pub subtasks: Vec<Arc<Task>>,
    /// How many the server refused.
    pub refused: usize,
}

/// Finish a task and its open subtasks. Errs when the task itself is refused.
pub fn check_off_with_subtasks(
    store: &mut impl StatusSender,
    task: &Task,
    tasks: &[Arc<Task>],
) -> Result<CheckOff, String> {
    let subtasks = subtasks_to_finish(task, tasks);
    store.send_status(done_write(task))?;
    let mut finished = Vec::new();
    let mut refused = 0;
    for s in subtasks {
        match store.send_status(done_write(&s)) {
            Ok(()) => finished.push(s),
            Err(_) => refused += 1,
        }
    }
    Ok(CheckOff {
        subtasks: finished,
        refused,
    })
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct UndoCheckOff {
    pub restored: Vec<String>,
    pub failed: usize,
}

/// Undo a check-off: each task still done goes back. `current` reads a task as shown now.
pub fn undo_check_off(
    store: &mut impl StatusSender,
    before: &[Arc<Task>],
    current: impl Fn(&str) -> Option<Task>,
) -> UndoCheckOff {
    let mut out = UndoCheckOff::default();
    for b in before {
        let still_done = current(&b.id).is_some_and(|now| {
            now.deleted_at.is_none() && now.category() == TaskStatusCategory::Done
        });
        if !still_done {
            continue;
        }
        match store.send_status(status_back_write(b)) {
            Ok(()) => out.restored.push(b.id.clone()),
            Err(_) => out.failed += 1,
        }
    }
    out
}

/// Where a task goes back into my Focus line-up after an Undo: after the nearest task before it
/// that is still lined up; None is the top (`focusAnchor`).
pub fn focus_anchor(
    task_id: &str,
    lineup_before: &[&str],
    lineup_now: &HashSet<String>,
) -> Option<String> {
    let at = lineup_before.iter().position(|id| *id == task_id)?;
    lineup_before[..at]
        .iter()
        .rev()
        .find(|id| !id.is_empty() && lineup_now.contains(**id))
        .map(|id| id.to_string())
}
