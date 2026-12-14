//! Subtasks one level deep and blocked-by edges (`helpers.ts` :700-860).
//!
//! The trap: nothing is ever invisible. A child whose parent isn't in the set reads as top-level,
//! and an edge from a blocker that isn't live and open blocks nothing.

use std::sync::Arc;

use std::collections::{HashMap, HashSet, VecDeque};

use moduo_contracts::model::{Task, TaskRelation};
use moduo_contracts::vocab::TaskStatus;

/// Children by parent id among `tasks`, in incoming order (`subtasksByParent`).
pub fn subtasks_by_parent(tasks: &[Arc<Task>]) -> HashMap<String, Vec<Arc<Task>>> {
    let ids: HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
    let mut map: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    for task in tasks {
        let Some(parent) = task.parent_id.as_deref() else {
            continue;
        };
        if parent.is_empty() || !ids.contains(parent) || parent == task.id {
            continue;
        }
        map.entry(parent.to_string())
            .or_default()
            .push(task.clone());
    }
    map
}

/// Done over total; archived children count toward neither.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SubtaskProgress {
    pub done: usize,
    pub total: usize,
}

pub fn subtask_progress(children: &[Arc<Task>]) -> SubtaskProgress {
    let mut p = SubtaskProgress::default();
    for child in children {
        if child.status == TaskStatus::Archived {
            continue;
        }
        p.total += 1;
        if child.status == TaskStatus::Done {
            p.done += 1;
        }
    }
    p
}

/// The ids hidden from a scope's top level: subtasks whose parent is in the same set.
pub fn nested_subtask_ids(scope_tasks: &[Arc<Task>], nest: bool) -> HashSet<String> {
    if !nest {
        return HashSet::new();
    }
    let ids: HashSet<&str> = scope_tasks.iter().map(|t| t.id.as_str()).collect();
    scope_tasks
        .iter()
        .filter(|t| {
            t.parent_id
                .as_deref()
                .is_some_and(|p| !p.is_empty() && p != t.id && ids.contains(p))
        })
        .map(|t| t.id.clone())
        .collect()
}

/// Whether `active` may be dropped onto `target` as its subtask (`canNestUnder`).
pub fn can_nest_under(active: &Task, target: &Task, has_children: impl Fn(&str) -> bool) -> bool {
    !has_children(&active.id)
        && target.id != active.id
        && Some(target.id.as_str()) != active.parent_id.as_deref()
        && target.parent_id.as_deref().is_none_or(str::is_empty)
}

/// Not finished: To do, In progress or Backlog (`isUnfinished`).
pub fn is_unfinished(task: &Task) -> bool {
    !task.category().is_closed()
}

/// Tasks with at least one live, open blocker in `tasks` (`blockedTaskIds`).
pub fn blocked_task_ids(tasks: &[Arc<Task>], relations: &[TaskRelation]) -> HashSet<String> {
    let open: HashSet<&str> = tasks
        .iter()
        .filter(|t| is_unfinished(t))
        .map(|t| t.id.as_str())
        .collect();
    relations
        .iter()
        .filter(|r| {
            r.blocker_task_id != r.blocked_task_id && open.contains(r.blocker_task_id.as_str())
        })
        .map(|r| r.blocked_task_id.clone())
        .collect()
}

/// "What's actually next" from a task: its open blockers that aren't blocked (`frontierTasks`).
pub fn frontier_tasks(
    task_id: &str,
    tasks: &[Arc<Task>],
    relations: &[TaskRelation],
) -> Vec<Arc<Task>> {
    let by_id: HashMap<&str, &Arc<Task>> = tasks.iter().map(|t| (t.id.as_str(), t)).collect();
    let mut blockers_of: HashMap<&str, Vec<&str>> = HashMap::new();
    for r in relations {
        if r.blocker_task_id != r.blocked_task_id {
            blockers_of
                .entry(r.blocked_task_id.as_str())
                .or_default()
                .push(r.blocker_task_id.as_str());
        }
    }
    let mut frontier = Vec::new();
    let mut visited: HashSet<&str> = HashSet::from([task_id]);
    let mut queue: VecDeque<&str> = blockers_of.get(task_id).cloned().unwrap_or_default().into();
    while let Some(id) = queue.pop_front() {
        if !visited.insert(id) {
            continue;
        }
        let Some(task) = by_id.get(id) else { continue };
        if !is_unfinished(task) {
            continue;
        }
        let own: Vec<&str> = blockers_of
            .get(id)
            .map(|b| {
                b.iter()
                    .copied()
                    .filter(|b| by_id.get(b).is_some_and(|t| is_unfinished(t)))
                    .collect()
            })
            .unwrap_or_default();
        if own.is_empty() {
            frontier.push((*task).clone());
        } else {
            queue.extend(own);
        }
    }
    frontier
}

/// Would a blocker → task edge close a loop (`wouldCreateCycle`): does `task` already wait on
/// `blocker`'s chain the other way?
pub fn would_create_cycle(blocker: &str, task: &str, edges: &[(String, String)]) -> bool {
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
