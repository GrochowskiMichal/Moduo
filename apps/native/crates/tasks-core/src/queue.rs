//! The read half of personal queues (`queue.ts`, TV-D4) the selectors need: my line-up, others'
//! claims and my queued tasks. The rest of the queue (moves, writes) is NT-10.
//!
//! The trap: queue keys compare bytewise (`task_queue.position` is COLLATE "C"), never by locale.

use std::collections::HashMap;

use moduo_contracts::model::{Task, TaskQueueEntry};
use moduo_contracts::vocab::TaskStatus;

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
pub fn queue_tasks(mine: &[TaskQueueEntry], kept: &[TaskQueueEntry], tasks: &[Task]) -> Vec<Task> {
    let by_id: HashMap<&str, &Task> = tasks.iter().map(|t| (t.id.as_str(), t)).collect();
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
pub fn open_queue_count(queued: &[Task]) -> usize {
    queued.iter().filter(|t| t.category().is_open()).count()
}
