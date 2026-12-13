//! The indexes over the snapshot's tables (step 3 of the native perf plan), built on the store's
//! thread and carried in the snapshot: the views look a task's tags, children or blockers up
//! instead of scanning every row for every row.
//!
//! Each index has two entry points: `apply(&Changes, &Tables)` catches up with what one build of
//! the snapshot changed (per id), and `rebuild(&Tables)` builds it whole, the reference `apply` is
//! tested against (`tests/it/indexes.rs`, and the store's `tests/it/pool.rs` end to end).
//!
//! The traps:
//!   - **An index files raw rows; readers filter.** A rule that reads another table or the clock
//!     (a tag's name, a blocker being open, a scheduled time having passed) is applied on read, so
//!     no index goes stale when that other thing moves.
//!   - **Order is the table's** (`seq`), or position then the table's order for children: the same
//!     order a stable sort of the list gives, so a reader that used to scan the list sees the same.
//!   - **"Live" is not deleted**, as `derived::live_tasks_of` reads it (`deleted_at` set and
//!     non-empty).

mod group;

use std::collections::HashSet;
use std::sync::Arc;

use jiff::Timestamp;
use moduo_contracts::model::{Tag, TagLink, Task, TaskQueueEntry, TaskRelation, TaskWaitingEntry};

use crate::subtasks::is_unfinished;
use crate::table::Table;

pub use group::{Filing, Index, Place};

/// One table's changes since the last build. Ids name rows by the table's `id`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TableChanges {
    /// Read whole, or every row's place may have moved: rebuild what reads this table.
    pub full: bool,
    /// Rows shown new or changed.
    pub upserted: HashSet<String>,
    /// Rows no longer shown.
    pub removed: HashSet<String>,
}

/// What one build of the snapshot changed in the tables the indexes read (`None`: unchanged).
#[derive(Clone, Copy, Debug, Default)]
pub struct Changes<'a> {
    /// Everything may have changed: rebuild every index.
    pub full: bool,
    /// The tasks (live and archived projects' together: the store's one table).
    pub tasks: Option<&'a TableChanges>,
    pub tag_links: Option<&'a TableChanges>,
    pub relations: Option<&'a TableChanges>,
    pub waiting: Option<&'a TableChanges>,
    pub queue: Option<&'a TableChanges>,
}

/// The tables the indexes read, as the snapshot holds them.
#[derive(Clone, Copy, Debug)]
pub struct Tables<'a> {
    /// The live projects' tasks (`Snapshot::tasks`).
    pub tasks: &'a Table<Task>,
    pub tag_links: &'a Table<TagLink>,
    pub relations: &'a Table<TaskRelation>,
    pub waiting: &'a Table<TaskWaitingEntry>,
    pub queue: &'a Table<TaskQueueEntry>,
}

/// Not deleted (`derived::live_tasks_of`).
pub fn is_live(task: &Task) -> bool {
    task.deleted_at.as_deref().is_none_or(str::is_empty)
}

/// A task link's task.
pub struct TagsFiling;
impl Filing for TagsFiling {
    type Row = TagLink;
    type Order = u64;
    fn place(l: &TagLink, seq: u64) -> Place<'_, u64> {
        (l.entity_type == "task").then_some((l.entity_id.as_str(), seq))
    }
}

/// A waiting entry's task.
pub struct WaitingFiling;
impl Filing for WaitingFiling {
    type Row = TaskWaitingEntry;
    type Order = u64;
    fn place(w: &TaskWaitingEntry, seq: u64) -> Place<'_, u64> {
        Some((w.task_id.as_str(), seq))
    }
}

/// A task under its parent, deleted ones too, in position order (then the table's: a stable
/// sort of the list by position).
pub struct ChildrenFiling;
impl Filing for ChildrenFiling {
    type Row = Task;
    type Order = (String, u64);
    fn place(t: &Task, seq: u64) -> Place<'_, (String, u64)> {
        let parent = t
            .parent_id
            .as_deref()
            .filter(|p| !p.is_empty() && *p != t.id)?;
        Some((parent, (t.position.clone(), seq)))
    }
}

/// A live task under its project.
pub struct BucketFiling;
impl Filing for BucketFiling {
    type Row = Task;
    type Order = u64;
    fn place(t: &Task, seq: u64) -> Place<'_, u64> {
        is_live(t).then_some((t.bucket_id.as_str(), seq))
    }
}

/// A live open task under its project (the rail's counts).
pub struct OpenFiling;
impl Filing for OpenFiling {
    type Row = Task;
    type Order = u64;
    fn place(t: &Task, seq: u64) -> Place<'_, u64> {
        (is_live(t) && t.category().is_open()).then_some((t.bucket_id.as_str(), seq))
    }
}

/// A live open task with a scheduled time, under its project, by that time: the ones that may
/// drift (`isDrifted` reads the clock, so the count is taken on read).
pub struct ScheduledFiling;
impl Filing for ScheduledFiling {
    type Row = Task;
    type Order = (Timestamp, u64);
    fn place(t: &Task, seq: u64) -> Place<'_, (Timestamp, u64)> {
        if !is_live(t) || !crate::is_open_task(t) {
            return None;
        }
        let at = t.scheduled_at.as_deref()?.parse::<Timestamp>().ok()?;
        Some((t.bucket_id.as_str(), (at, seq)))
    }
}

/// A relation under the task it blocks.
pub struct BlockersFiling;
impl Filing for BlockersFiling {
    type Row = TaskRelation;
    type Order = u64;
    fn place(r: &TaskRelation, seq: u64) -> Place<'_, u64> {
        Some((r.blocked_task_id.as_str(), seq))
    }
}

/// A relation under its blocker.
pub struct DependentsFiling;
impl Filing for DependentsFiling {
    type Row = TaskRelation;
    type Order = u64;
    fn place(r: &TaskRelation, seq: u64) -> Place<'_, u64> {
        Some((r.blocker_task_id.as_str(), seq))
    }
}

/// A queue row under its task.
pub struct QueueFiling;
impl Filing for QueueFiling {
    type Row = TaskQueueEntry;
    type Order = u64;
    fn place(q: &TaskQueueEntry, seq: u64) -> Place<'_, u64> {
        Some((q.task_id.as_str(), seq))
    }
}

/// Every task under its assignee, deleted ones too (`my_tasks_scope` reads the whole list).
pub struct AssigneeFiling;
impl Filing for AssigneeFiling {
    type Row = Task;
    type Order = u64;
    fn place(t: &Task, seq: u64) -> Place<'_, u64> {
        let who = t.assignee_id.as_deref()?;
        Some((who, seq))
    }
}

/// Every index, as one snapshot carries them. A clone is a pointer copy per map.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TaskIndexes {
    /// Task id → its tag links (task links only), in table order.
    pub tags: Index<TagsFiling>,
    /// Task id → its waiting entries.
    pub waiting: Index<WaitingFiling>,
    /// Parent id → its children (deleted and Won't do too), by position.
    pub children: Index<ChildrenFiling>,
    /// Project id → its live tasks.
    pub by_bucket: Index<BucketFiling>,
    /// Project id → its live open tasks.
    pub open_by_bucket: Index<OpenFiling>,
    /// Project id → its live open tasks with a scheduled time, by that time.
    pub scheduled_by_bucket: Index<ScheduledFiling>,
    /// Task id → the relations that block it.
    pub blockers: Index<BlockersFiling>,
    /// Task id → the relations it blocks.
    pub dependents: Index<DependentsFiling>,
    /// Task id → its queue rows (everyone's).
    pub queue: Index<QueueFiling>,
    /// User id → the tasks assigned to them.
    pub by_assignee: Index<AssigneeFiling>,
}

impl TaskIndexes {
    /// Every index built whole.
    pub fn rebuild(t: &Tables) -> Self {
        Self {
            tags: Index::rebuild(t.tag_links),
            waiting: Index::rebuild(t.waiting),
            children: Index::rebuild(t.tasks),
            by_bucket: Index::rebuild(t.tasks),
            open_by_bucket: Index::rebuild(t.tasks),
            scheduled_by_bucket: Index::rebuild(t.tasks),
            blockers: Index::rebuild(t.relations),
            dependents: Index::rebuild(t.relations),
            queue: Index::rebuild(t.queue),
            by_assignee: Index::rebuild(t.tasks),
        }
    }

    /// Caught up with one build's changes.
    pub fn apply(&mut self, ch: &Changes, t: &Tables) {
        if ch.full {
            *self = Self::rebuild(t);
            return;
        }
        self.tags.apply(ch.tag_links, t.tag_links);
        self.waiting.apply(ch.waiting, t.waiting);
        self.children.apply(ch.tasks, t.tasks);
        self.by_bucket.apply(ch.tasks, t.tasks);
        self.open_by_bucket.apply(ch.tasks, t.tasks);
        self.scheduled_by_bucket.apply(ch.tasks, t.tasks);
        self.blockers.apply(ch.relations, t.relations);
        self.dependents.apply(ch.relations, t.relations);
        self.queue.apply(ch.queue, t.queue);
        self.by_assignee.apply(ch.tasks, t.tasks);
    }

    // ── reads ──

    /// A task's tag names in link order, deleted tags left out (the List row's `tags`).
    pub fn tag_names(&self, task_id: &str, tags: &Table<Tag>) -> Vec<String> {
        self.tags
            .of(task_id)
            .filter_map(|l| tags.get(&l.tag_id).filter(|t| t.deleted_at.is_none()))
            .map(|t| t.name.clone())
            .collect()
    }

    /// The task waits on someone or something.
    pub fn is_waiting(&self, task_id: &str) -> bool {
        self.waiting.has(task_id)
    }

    /// A parent's children (deleted and Won't do too), in position order.
    pub fn children_of(&self, parent_id: &str) -> impl Iterator<Item = &Arc<Task>> + '_ {
        self.children.of(parent_id)
    }

    /// A parent's live children (Won't do too), in position order.
    pub fn live_children_of(&self, parent_id: &str) -> impl Iterator<Item = &Arc<Task>> + '_ {
        self.children.of(parent_id).filter(|t| is_live(t))
    }

    /// A task's subtasks done of all (`subtask_progress_by_task`): for a live task of `tasks` that
    /// isn't Won't do, over its live children that aren't Won't do; None without any.
    pub fn subtask_progress_of(
        &self,
        task_id: &str,
        tasks: &Table<Task>,
    ) -> Option<crate::subtasks::SubtaskProgress> {
        use moduo_contracts::vocab::TaskStatus;
        let parent = tasks.get(task_id)?;
        if !is_live(parent) || parent.status == TaskStatus::Archived {
            return None;
        }
        let mut p = crate::subtasks::SubtaskProgress::default();
        for c in self.live_children_of(task_id) {
            if c.status == TaskStatus::Archived {
                continue;
            }
            p.total += 1;
            if c.status == TaskStatus::Done {
                p.done += 1;
            }
        }
        (p.total > 0).then_some(p)
    }

    /// A project's live open tasks (the rail's count).
    pub fn open_in(&self, bucket_id: &str) -> usize {
        self.open_by_bucket.len_of(bucket_id)
    }

    /// A project's drifted tasks at `now` (`isDrifted`).
    pub fn drift_in(&self, bucket_id: &str, now: Timestamp) -> usize {
        self.scheduled_by_bucket
            .before(bucket_id, &(now, 0))
            .count()
    }

    /// A task has a live, open blocker (`blockedTaskIds` over the live tasks).
    pub fn is_blocked(&self, task_id: &str, tasks: &Table<Task>) -> bool {
        self.blockers.of(task_id).any(|r| {
            r.blocker_task_id != r.blocked_task_id
                && tasks
                    .get(&r.blocker_task_id)
                    .is_some_and(|b| is_live(b) && is_unfinished(b))
        })
    }

    /// A task's live blockers, in relation order.
    pub fn blockers_of<'a>(
        &'a self,
        task_id: &str,
        tasks: &'a Table<Task>,
    ) -> impl Iterator<Item = &'a Arc<Task>> + 'a {
        self.blockers
            .of(task_id)
            .filter_map(|r| tasks.get(&r.blocker_task_id).filter(|t| is_live(t)))
    }

    /// The live tasks a task blocks, in relation order.
    pub fn dependents_of<'a>(
        &'a self,
        task_id: &str,
        tasks: &'a Table<Task>,
    ) -> impl Iterator<Item = &'a Arc<Task>> + 'a {
        self.dependents
            .of(task_id)
            .filter_map(|r| tasks.get(&r.blocked_task_id).filter(|t| is_live(t)))
    }

    /// A task's queue rows (everyone's), in table order.
    pub fn queue_of(&self, task_id: &str) -> impl Iterator<Item = &Arc<TaskQueueEntry>> + '_ {
        self.queue.of(task_id)
    }

    /// The tasks assigned to `user_id` (deleted ones too), in table order.
    pub fn assigned_to(&self, user_id: &str) -> impl Iterator<Item = &Arc<Task>> + '_ {
        self.by_assignee.of(user_id)
    }
}
