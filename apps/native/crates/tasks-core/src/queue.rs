//! Personal queues (`queue.ts`, TV-D4): my line-up, others' claims, my queued tasks, and how a
//! drag in the Queue becomes one move. A task leaves every queue when it's done, archived or
//! deleted; restoring it never puts it back.
//!
//! The trap: queue keys compare bytewise (`task_queue.position` is COLLATE "C"), never by locale,
//! and a drag anchors only on a task still queued on the server (a just-finished one still showing
//! never counts).

use std::sync::Arc;

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use moduo_contracts::model::{Task, TaskQueueEntry};
use moduo_contracts::vocab::TaskStatus;

use crate::check_off::focus_anchor;
use crate::order::positions::between_positions;

/// One person's line-up, in order (`queueEntriesOf`).
pub fn queue_entries_of(entries: &[TaskQueueEntry], user_id: Option<&str>) -> Vec<TaskQueueEntry> {
    let Some(user) = user_id.filter(|u| !u.is_empty()) else {
        return Vec::new();
    };
    let mut out: Vec<TaskQueueEntry> = entries
        .iter()
        .filter(|e| e.user_id == user)
        .cloned()
        .collect();
    out.sort_by(|a, b| a.position.cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
    out
}

/// Who else has each task queued, earliest first (`claimsByTask`).
pub fn claims_by_task(
    entries: &[TaskQueueEntry],
    user_id: Option<&str>,
) -> HashMap<String, Vec<String>> {
    let mut others: Vec<&TaskQueueEntry> = entries
        .iter()
        .filter(|e| Some(e.user_id.as_str()) != user_id)
        .collect();
    others.sort_by(|a, b| {
        a.queued_at
            .cmp(&b.queued_at)
            .then_with(|| a.user_id.cmp(&b.user_id))
    });
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    for e in others {
        let list = map.entry(e.task_id.clone()).or_default();
        if !list.contains(&e.user_id) {
            list.push(e.user_id.clone());
        }
    }
    map
}

/// My queue's tasks in order, the ones I just finished still in place (`queueTasks`).
pub fn queue_tasks(
    mine: &[TaskQueueEntry],
    kept: &[TaskQueueEntry],
    tasks: &[Arc<Task>],
) -> Vec<Arc<Task>> {
    let by_id: HashMap<&str, &Arc<Task>> = tasks.iter().map(|t| (t.id.as_str(), t)).collect();
    let mut rows: Vec<&TaskQueueEntry> = mine
        .iter()
        .chain(kept.iter().filter(|r| {
            by_id
                .get(r.task_id.as_str())
                .is_some_and(|t| t.status == TaskStatus::Done)
        }))
        .collect();
    rows.sort_by(|a, b| a.position.cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for row in rows {
        if !seen.insert(row.task_id.as_str()) {
            continue;
        }
        if let Some(t) = by_id.get(row.task_id.as_str()) {
            if t.status != TaskStatus::Archived {
                out.push((*t).clone());
            }
        }
    }
    out
}

/// My open queued tasks: the Queue row's count (`openQueueCount`).
pub fn open_queue_count(queued: &[Arc<Task>]) -> usize {
    queued.iter().filter(|t| t.category().is_open()).count()
}

/// Replace my rows in a workspace with what a queue op returned (`withOwnQueue`).
pub fn with_own_queue(
    entries: &[TaskQueueEntry],
    workspace_id: &str,
    user_id: &str,
    own: &[TaskQueueEntry],
) -> Vec<TaskQueueEntry> {
    entries
        .iter()
        .filter(|e| e.user_id != user_id || e.workspace_id != workspace_id)
        .chain(own.iter())
        .cloned()
        .collect()
}

/// Every person's row for a task goes (`withoutTask`); the same rows when it had none.
pub fn without_task<'a>(entries: &'a [TaskQueueEntry], task_id: &str) -> Cow<'a, [TaskQueueEntry]> {
    if entries.iter().any(|e| e.task_id == task_id) {
        Cow::Owned(
            entries
                .iter()
                .filter(|e| e.task_id != task_id)
                .cloned()
                .collect(),
        )
    } else {
        Cow::Borrowed(entries)
    }
}

/// A position after everything in my queue, for an optimistic add at the end (`endOfQueue`).
pub fn end_of_queue(mine: &[TaskQueueEntry]) -> String {
    between_positions(mine.last().map(|e| e.position.as_str()), None)
}

/// One move in my queue: a task goes right after another, or to the top.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct QueueMove {
    pub task_id: String,
    pub after_task_id: Option<String>,
}

/// The one task a drag moved and the queued task it now follows (`queueMove`). `queued_ids` is
/// my queue on the server; shown ids not in it are skipped as anchors. None when nothing moved.
pub fn queue_move(queued_ids: &[&str], ordered_ids: &[&str]) -> Option<QueueMove> {
    let queued: HashSet<&str> = queued_ids.iter().copied().collect();
    let next: Vec<&str> = ordered_ids
        .iter()
        .copied()
        .filter(|id| queued.contains(id))
        .collect();
    let prev: Vec<&str> = queued_ids
        .iter()
        .copied()
        .filter(|id| next.contains(id))
        .collect();
    if next.len() != prev.len() || next == prev {
        return None;
    }
    // One item moved: the one whose removal makes both orders agree, at the first difference.
    let first = next.iter().zip(&prev).position(|(a, b)| a != b)?;
    for task_id in [next[first], prev[first]] {
        let a: Vec<&str> = next.iter().copied().filter(|id| *id != task_id).collect();
        let b: Vec<&str> = prev.iter().copied().filter(|id| *id != task_id).collect();
        if a == b {
            let at = next.iter().position(|id| *id == task_id)?;
            return Some(QueueMove {
                task_id: task_id.to_string(),
                after_task_id: at.checked_sub(1).map(|i| next[i].to_string()),
            });
        }
    }
    None
}

/// Where a moved row sits until the server answers (`movedPosition`).
pub fn moved_position(
    mine: &[TaskQueueEntry],
    task_id: &str,
    after_task_id: Option<&str>,
) -> String {
    let rest: Vec<&TaskQueueEntry> = mine.iter().filter(|e| e.task_id != task_id).collect();
    let at = after_task_id.and_then(|a| rest.iter().position(|e| e.task_id == a));
    let before = at.map(|i| rest[i].position.as_str());
    let after = rest
        .get(at.map_or(0, |i| i + 1))
        .map(|e| e.position.as_str());
    between_positions(before, after)
}

/// The single moves that turn `current` into `target` (`queueMoves`, "Arrange by project" and
/// its Undo). Ids in only one of the two are left alone.
pub fn queue_moves(current: &[&str], target: &[&str]) -> Vec<QueueMove> {
    let shared: HashSet<&str> = current.iter().copied().collect();
    let goal: Vec<&str> = target
        .iter()
        .copied()
        .filter(|id| shared.contains(id))
        .collect();
    let in_goal: HashSet<&str> = goal.iter().copied().collect();
    let mut order: Vec<&str> = current
        .iter()
        .copied()
        .filter(|id| in_goal.contains(id))
        .collect();
    let mut moves = Vec::new();
    for (i, id) in goal.iter().enumerate() {
        if order.get(i) == Some(id) {
            continue;
        }
        if let Some(from) = order.iter().position(|x| x == id) {
            order.remove(from);
        }
        order.insert(i.min(order.len()), id);
        moves.push(QueueMove {
            task_id: id.to_string(),
            after_task_id: i.checked_sub(1).map(|p| goal[p].to_string()),
        });
    }
    moves
}

/// My line-up after `moves`, each placed as a drag would place it (`applyQueueMoves`).
pub fn apply_queue_moves(mine: &[TaskQueueEntry], moves: &[QueueMove]) -> Vec<TaskQueueEntry> {
    let mut rows = mine.to_vec();
    rows.sort_by(|a, b| a.position.cmp(&b.position));
    for m in moves {
        let position = moved_position(&rows, &m.task_id, m.after_task_id.as_deref());
        for row in rows.iter_mut().filter(|e| e.task_id == m.task_id) {
            row.position = position.clone();
        }
        rows.sort_by(|a, b| a.position.cmp(&b.position));
    }
    rows
}

/// "Mike’s", "Mike’s and Ola’s", "Mike’s, Ola’s and Sam’s".
fn possessives(names: &[&str]) -> String {
    let parts: Vec<String> = names.iter().map(|n| format!("{n}’s")).collect();
    match parts.split_last() {
        None => String::new(),
        Some((last, [])) => last.clone(),
        Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
    }
}

/// The claim marker's words (`claimLabel`): "In Mike’s Focus" (call 61: the Queue is Focus).
pub fn claim_label(names: &[&str]) -> String {
    if names.is_empty() {
        return String::new();
    }
    format!("In {} Focus", possessives(names))
}

/// The note after adding a task to Focus that someone else has too (`alsoInLabel`, D4-2).
pub fn also_in_label(names: &[&str]) -> String {
    if names.is_empty() {
        return String::new();
    }
    format!("Also in {} Focus", possessives(names))
}

/// The queue ops a Focus Undo needs (the runtime's `opQueueAdd`, `opQueueReorder`); each answers
/// with my whole line-up in the workspace.
pub trait QueueOps {
    fn op_queue_add(
        &mut self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<TaskQueueEntry>, String>;
    fn op_queue_reorder(
        &mut self,
        workspace_id: &str,
        task_id: &str,
        after_task_id: Option<&str>,
    ) -> Result<Vec<TaskQueueEntry>, String>;
}

/// Put a task back in my Focus line-up where it was (`restoreFocusPlace`): added at the end, then
/// placed after the nearest task before it that the server's answer still lines up, never by the
/// copy, which may still show the row the check-off took out.
pub fn restore_focus_place(
    ops: &mut impl QueueOps,
    workspace_id: &str,
    task_id: &str,
    lineup_before: &[&str],
) -> Result<Vec<TaskQueueEntry>, String> {
    let mine = ops.op_queue_add(workspace_id, task_id)?;
    let others: HashSet<String> = mine
        .into_iter()
        .map(|e| e.task_id)
        .filter(|id| id != task_id)
        .collect();
    let after = focus_anchor(task_id, lineup_before, &others);
    ops.op_queue_reorder(workspace_id, task_id, after.as_deref())
}
