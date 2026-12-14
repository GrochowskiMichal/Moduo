//! The Tasks data every surface derives across the workspace (`derived.ts`, TV-D11a), from the
//! store's snapshot lists.
//!
//! The trap: each selector is cached on the identity of its inputs (`memo.rs`). The store keeps an
//! unchanged table's `Arc` between snapshots, so a write to one task recomputes only what reads the
//! tasks, every view of the workspace shares one result, and a list's redraw check (`Arc` pointer
//! identity) holds. Build a new list per call and every view redraws on every frame. Keep one
//! `TasksSelectors` per workspace (the TypeScript caches are module globals).

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use jiff::Timestamp;
use moduo_contracts::model::{
    Area, Bucket, ProjectStatus, Task, TaskQueueEntry, TaskRelation, TaskReminder,
};
use moduo_contracts::vocab::TaskStatus;

use crate::memo::{Lazy, Memo};
use crate::queue::{claims_by_task, open_queue_count, queue_entries_of, queue_tasks};
use crate::statuses::status_set_for;
use crate::subtasks::{
    blocked_task_ids, frontier_tasks, subtask_progress, subtasks_by_parent, SubtaskProgress,
};
use crate::table::Table;

type Rows<T> = Arc<Vec<T>>;

fn live_positioned<T: Clone>(
    rows: &[T],
    deleted: impl Fn(&T) -> bool,
    position: impl Fn(&T) -> &str,
) -> Vec<T> {
    let mut out: Vec<T> = rows.iter().filter(|r| !deleted(r)).cloned().collect();
    out.sort_by(|a, b| position(a).cmp(position(b)));
    out
}

fn deleted(at: &Option<String>) -> bool {
    at.as_deref().is_some_and(|s| !s.is_empty())
}

fn count_by(tasks: &[Arc<Task>], keep: impl Fn(&Task) -> bool) -> HashMap<String, usize> {
    let mut counts = HashMap::new();
    for t in tasks.iter().filter(|t| keep(t)) {
        *counts.entry(t.bucket_id.clone()).or_insert(0) += 1;
    }
    counts
}

fn edges_by(
    live: &HashMap<String, Arc<Task>>,
    relations: &[TaskRelation],
    from: impl Fn(&TaskRelation) -> &str,
    to: impl Fn(&TaskRelation) -> &str,
) -> HashMap<String, Vec<Arc<Task>>> {
    let mut map: HashMap<String, Vec<Arc<Task>>> = HashMap::new();
    for rel in relations {
        let Some(task) = live.get(to(rel)) else {
            continue;
        };
        map.entry(from(rel).to_string())
            .or_default()
            .push(task.clone());
    }
    map
}

/// The store lists `tasks_data_of` reads, each the snapshot's own `Arc`.
#[derive(Clone, Debug, Default)]
pub struct TasksTables {
    pub tasks: Rows<Arc<Task>>,
    pub buckets: Rows<Bucket>,
    pub archived_tasks: Rows<Arc<Task>>,
    pub archived_buckets: Rows<Bucket>,
    pub relations: Rows<TaskRelation>,
    pub statuses: Rows<ProjectStatus>,
    pub areas: Rows<Area>,
    /// Every queue row I can see.
    pub queue: Rows<TaskQueueEntry>,
    /// My rows for tasks finished this session (kept in place until the next load).
    pub kept: Rows<TaskQueueEntry>,
    pub reminders: Rows<TaskReminder>,
    pub offline: bool,
}

/// Everything the Tasks views show and their commands read, from one snapshot (`TasksData`).
///
/// The maps the views don't read on every change (counts, subtasks, blockers, the queue's tasks)
/// are [`Lazy`]: worked out on their first read, so a change of one task costs nothing for them.
/// The views read a task's children, blockers and counts from the snapshot's indexes instead.
#[derive(Clone, Debug)]
pub struct TasksData {
    pub all_buckets: Rows<Bucket>,
    pub all_tasks: Lazy<TaskList>,
    pub live_buckets: Rows<Bucket>,
    pub inbox: Arc<Option<Bucket>>,
    pub live_tasks: Rows<Arc<Task>>,
    pub archived_buckets: Rows<Bucket>,
    pub archived_tasks: Rows<Arc<Task>>,
    /// User buckets (the Inbox excluded), position-sorted.
    pub buckets: Rows<Bucket>,
    pub areas: Rows<Area>,
    pub statuses: Rows<ProjectStatus>,
    pub status_by_id: Arc<HashMap<String, ProjectStatus>>,
    pub open_task_count_by_bucket: Lazy<HashMap<String, usize>>,
    pub task_count_by_bucket: Lazy<HashMap<String, usize>>,
    pub subtasks_by_parent: Lazy<TasksBy>,
    pub subtask_progress_by_task: Lazy<HashMap<String, SubtaskProgress>>,
    pub blocked_ids: Lazy<HashSet<String>>,
    pub blockers_by_task: Lazy<TasksBy>,
    pub dependents_by_task: Lazy<TasksBy>,
    pub all_queue_rows: Rows<TaskQueueEntry>,
    pub my_queue_entries: Rows<TaskQueueEntry>,
    pub queued_task_ids: Arc<HashSet<String>>,
    pub queue_claims: Arc<HashMap<String, Vec<String>>>,
    pub queued_tasks: Lazy<TaskList>,
    pub queue_count: Lazy<usize>,
    pub reminders: Rows<TaskReminder>,
    pub offline: bool,
}

type ById<T> = HashMap<String, T>;
type Uid = Option<String>;
type KeptAndLive = (Rows<TaskQueueEntry>, Rows<Arc<Task>>);
/// A list of shared tasks.
type TaskList = Vec<Arc<Task>>;
/// Shared tasks by an id (a parent, a blocker).
type TasksBy = HashMap<String, Vec<Arc<Task>>>;

/// The workspace's selectors and their caches.
#[derive(Default)]
pub struct TasksSelectors {
    all_buckets: Memo<Vec<Bucket>, Rows<Bucket>, Vec<Bucket>>,
    all_tasks: Memo<TaskList, Rows<Arc<Task>>, TaskList>,
    live_buckets: Memo<Vec<Bucket>, (), Vec<Bucket>>,
    inbox: Memo<Vec<Bucket>, Uid, Option<Bucket>>,
    user_buckets: Memo<Vec<Bucket>, (), Vec<Bucket>>,
    live_tasks: Memo<TaskList, (), TaskList>,
    archived_buckets: Memo<Vec<Bucket>, (), Vec<Bucket>>,
    archived_tasks: Memo<TaskList, (), TaskList>,
    areas: Memo<Vec<Area>, (), Vec<Area>>,
    task_by_id: Memo<TaskList, (), ById<Arc<Task>>>,
    bucket_by_id: Memo<Vec<Bucket>, (), ById<Bucket>>,
    status_by_id: Memo<Vec<ProjectStatus>, (), ById<ProjectStatus>>,
    open_counts: Memo<TaskList, (), HashMap<String, usize>>,
    task_counts: Memo<TaskList, (), HashMap<String, usize>>,
    drift_counts: Memo<TaskList, String, HashMap<String, usize>>,
    subtasks: Memo<TaskList, (), TasksBy>,
    progress: Memo<TaskList, (), HashMap<String, SubtaskProgress>>,
    blocked: Memo<TaskList, Rows<TaskRelation>, HashSet<String>>,
    blockers: Memo<TaskList, Rows<TaskRelation>, TasksBy>,
    dependents: Memo<TaskList, Rows<TaskRelation>, TasksBy>,
    workspace_queue: Memo<Vec<TaskQueueEntry>, Uid, Vec<TaskQueueEntry>>,
    my_queue: Memo<Vec<TaskQueueEntry>, Uid, Vec<TaskQueueEntry>>,
    queued_ids: Memo<Vec<TaskQueueEntry>, (), HashSet<String>>,
    claims: Memo<Vec<TaskQueueEntry>, Uid, HashMap<String, Vec<String>>>,
    queued_tasks: Memo<Vec<TaskQueueEntry>, KeptAndLive, TaskList>,
    queue_count: Memo<TaskList, (), usize>,
    tasks_data: Memo<TasksTables, (Uid, Uid), TasksData>,
}

impl TasksSelectors {
    /// Visible and archived projects together (an archive's Undo edits rows still archived).
    pub fn all_buckets_of(&self, rows: &Rows<Bucket>, archived: &Rows<Bucket>) -> Rows<Bucket> {
        if archived.is_empty() {
            return rows.clone();
        }
        self.all_buckets.get(rows, archived.clone(), || {
            rows.iter().chain(archived.iter()).cloned().collect()
        })
    }

    /// Visible and archived tasks together.
    pub fn all_tasks_of(
        &self,
        rows: &Rows<Arc<Task>>,
        archived: &Rows<Arc<Task>>,
    ) -> Rows<Arc<Task>> {
        if archived.is_empty() {
            return rows.clone();
        }
        self.all_tasks.get(rows, archived.clone(), || {
            rows.iter().chain(archived.iter()).cloned().collect()
        })
    }

    /// Live buckets in the store's order, the Inbox included.
    pub fn live_buckets_of(&self, buckets: &Rows<Bucket>) -> Rows<Bucket> {
        self.live_buckets.get(buckets, (), || {
            buckets
                .iter()
                .filter(|b| !deleted(&b.deleted_at))
                .cloned()
                .collect()
        })
    }

    /// Your own Inbox (a teammate's may be visible too, so yours first).
    pub fn inbox_of(&self, buckets: &Rows<Bucket>, user_id: &Uid) -> Arc<Option<Bucket>> {
        self.inbox.get(buckets, user_id.clone(), || {
            let live = self.live_buckets_of(buckets);
            live.iter()
                .find(|b| b.is_system && Some(&b.owner_id) == user_id.as_ref())
                .or_else(|| live.iter().find(|b| b.is_system))
                .cloned()
        })
    }

    /// User buckets (the Inbox excluded), position-sorted.
    pub fn user_buckets_of(&self, buckets: &Rows<Bucket>) -> Rows<Bucket> {
        self.user_buckets.get(buckets, (), || {
            let live = self.live_buckets_of(buckets);
            let mut out: Vec<Bucket> = live.iter().filter(|b| !b.is_system).cloned().collect();
            out.sort_by(|a, b| a.position.cmp(&b.position));
            out
        })
    }

    /// Live tasks, position-sorted (bytewise).
    pub fn live_tasks_of(&self, tasks: &Rows<Arc<Task>>) -> Rows<Arc<Task>> {
        self.live_tasks.get(tasks, (), || {
            live_positioned(tasks, |t| deleted(&t.deleted_at), |t| &t.position)
        })
    }

    /// Archived projects, position-sorted.
    pub fn archived_buckets_of(&self, rows: &Rows<Bucket>) -> Rows<Bucket> {
        self.archived_buckets.get(rows, (), || {
            live_positioned(rows, |b| deleted(&b.deleted_at), |b| &b.position)
        })
    }

    /// Tasks of archived projects, position-sorted.
    pub fn archived_tasks_of(&self, rows: &Rows<Arc<Task>>) -> Rows<Arc<Task>> {
        self.archived_tasks.get(rows, (), || {
            live_positioned(rows, |t| deleted(&t.deleted_at), |t| &t.position)
        })
    }

    /// Areas in sidebar order.
    pub fn areas_of(&self, areas: &Rows<Area>) -> Rows<Area> {
        self.areas.get(areas, (), || {
            let mut out = areas.to_vec();
            out.sort_by(|a, b| {
                a.position
                    .partial_cmp(&b.position)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            out
        })
    }

    pub fn task_by_id_of(&self, rows: &Rows<Arc<Task>>) -> Arc<ById<Arc<Task>>> {
        self.task_by_id.get(rows, (), || {
            rows.iter().map(|t| (t.id.clone(), t.clone())).collect()
        })
    }

    pub fn bucket_by_id_of(&self, rows: &Rows<Bucket>) -> Arc<ById<Bucket>> {
        self.bucket_by_id.get(rows, (), || {
            rows.iter().map(|b| (b.id.clone(), b.clone())).collect()
        })
    }

    pub fn status_by_id_of(&self, rows: &Rows<ProjectStatus>) -> Arc<ById<ProjectStatus>> {
        self.status_by_id.get(rows, (), || {
            rows.iter().map(|s| (s.id.clone(), s.clone())).collect()
        })
    }

    /// The statuses a project's tasks use (the Inbox: the workspace default).
    pub fn statuses_for_bucket_of(
        &self,
        statuses: &[ProjectStatus],
        all_buckets: &Rows<Bucket>,
        bucket_id: &str,
    ) -> Vec<ProjectStatus> {
        let by_id = self.bucket_by_id_of(all_buckets);
        status_set_for(
            statuses,
            by_id.get(bucket_id).map(|b| (b.id.as_str(), b.is_system)),
        )
    }

    /// Open tasks per project: the sidebar counts. Backlog sits out.
    pub fn open_task_count_by_bucket_of(
        &self,
        live: &Rows<Arc<Task>>,
    ) -> Arc<HashMap<String, usize>> {
        self.open_counts
            .get(live, (), || count_by(live, |t| t.category().is_open()))
    }

    /// Every task a project's own list shows (not archived).
    pub fn task_count_by_bucket_of(&self, live: &Rows<Arc<Task>>) -> Arc<HashMap<String, usize>> {
        self.task_counts.get(live, (), || {
            count_by(live, |t| t.status != TaskStatus::Archived)
        })
    }

    /// Drifted tasks per project, keyed on `today` so it rolls over at midnight.
    pub fn drift_count_by_bucket_of(
        &self,
        live: &Rows<Arc<Task>>,
        today: &str,
    ) -> Arc<HashMap<String, usize>> {
        self.drift_counts.get(live, today.to_string(), || {
            let now = Timestamp::now();
            count_by(live, |t| crate::is_drifted(t, now))
        })
    }

    /// Live, non-archived children by parent id, in position order.
    pub fn subtasks_by_parent_of(
        &self,
        live: &Rows<Arc<Task>>,
    ) -> Arc<HashMap<String, Vec<Arc<Task>>>> {
        self.subtasks.get(live, (), || {
            let kept: Vec<Arc<Task>> = live
                .iter()
                .filter(|t| t.status != TaskStatus::Archived)
                .cloned()
                .collect();
            subtasks_by_parent(&kept)
        })
    }

    /// n/m per parent.
    pub fn subtask_progress_by_task_of(
        &self,
        live: &Rows<Arc<Task>>,
    ) -> Arc<HashMap<String, SubtaskProgress>> {
        self.progress.get(live, (), || {
            self.subtasks_by_parent_of(live)
                .iter()
                .map(|(id, children)| (id.clone(), subtask_progress(children)))
                .collect()
        })
    }

    /// Tasks with at least one live, open blocker.
    pub fn blocked_task_ids_of(
        &self,
        live: &Rows<Arc<Task>>,
        relations: &Rows<TaskRelation>,
    ) -> Arc<HashSet<String>> {
        self.blocked.get(live, relations.clone(), || {
            blocked_task_ids(live, relations)
        })
    }

    /// Live blocker tasks per blocked task.
    pub fn blockers_by_task_of(
        &self,
        live: &Rows<Arc<Task>>,
        relations: &Rows<TaskRelation>,
    ) -> Arc<HashMap<String, Vec<Arc<Task>>>> {
        self.blockers.get(live, relations.clone(), || {
            edges_by(
                &self.task_by_id_of(live),
                relations,
                |r| &r.blocked_task_id,
                |r| &r.blocker_task_id,
            )
        })
    }

    /// Live dependent tasks per blocker.
    pub fn dependents_by_task_of(
        &self,
        live: &Rows<Arc<Task>>,
        relations: &Rows<TaskRelation>,
    ) -> Arc<HashMap<String, Vec<Arc<Task>>>> {
        self.dependents.get(live, relations.clone(), || {
            edges_by(
                &self.task_by_id_of(live),
                relations,
                |r| &r.blocker_task_id,
                |r| &r.blocked_task_id,
            )
        })
    }

    /// A task's unblocked frontier (not cached, as in TypeScript).
    pub fn frontier_of(
        &self,
        live: &Rows<Arc<Task>>,
        relations: &Rows<TaskRelation>,
        task_id: &str,
    ) -> Vec<Arc<Task>> {
        frontier_tasks(task_id, live, relations)
    }

    /// Queue rows of this workspace only.
    pub fn workspace_queue_rows_of(
        &self,
        rows: &Rows<TaskQueueEntry>,
        workspace_id: &Uid,
    ) -> Rows<TaskQueueEntry> {
        self.workspace_queue.get(rows, workspace_id.clone(), || {
            rows.iter()
                .filter(|e| Some(&e.workspace_id) == workspace_id.as_ref())
                .cloned()
                .collect()
        })
    }

    /// My line-up, in order.
    pub fn my_queue_entries_of(
        &self,
        rows: &Rows<TaskQueueEntry>,
        user_id: &Uid,
    ) -> Rows<TaskQueueEntry> {
        self.my_queue.get(rows, user_id.clone(), || {
            queue_entries_of(rows, user_id.as_deref())
        })
    }

    pub fn queued_task_ids_of(&self, mine: &Rows<TaskQueueEntry>) -> Arc<HashSet<String>> {
        self.queued_ids.get(mine, (), || {
            mine.iter().map(|e| e.task_id.clone()).collect()
        })
    }

    /// Who else has each task queued.
    pub fn queue_claims_of(
        &self,
        rows: &Rows<TaskQueueEntry>,
        user_id: &Uid,
    ) -> Arc<HashMap<String, Vec<String>>> {
        self.claims.get(rows, user_id.clone(), || {
            claims_by_task(rows, user_id.as_deref())
        })
    }

    /// My queue's tasks in order, the ones I just finished still in place.
    pub fn queued_tasks_of(
        &self,
        mine: &Rows<TaskQueueEntry>,
        kept: &Rows<TaskQueueEntry>,
        live: &Rows<Arc<Task>>,
    ) -> Rows<Arc<Task>> {
        self.queued_tasks
            .get(mine, (kept.clone(), live.clone()), || {
                queue_tasks(mine, kept, live)
            })
    }

    /// The rail's Queue count: my open queued tasks.
    pub fn queue_count_of(&self, queued: &Rows<Arc<Task>>) -> Arc<usize> {
        self.queue_count
            .get(queued, (), || open_queue_count(queued))
    }

    /// Everything the Tasks views read, from one snapshot's lists (`tasksDataOf`).
    pub fn tasks_data_of(
        &self,
        tables: &Arc<TasksTables>,
        user_id: &Uid,
        workspace_id: &Uid,
    ) -> Arc<TasksData> {
        self.tasks_data
            .get(tables, (user_id.clone(), workspace_id.clone()), || {
                let live_tasks = self.live_tasks_of(&tables.tasks);
                let archived_tasks = self.archived_tasks_of(&tables.archived_tasks);
                self.assemble(tables, live_tasks, archived_tasks, user_id, workspace_id)
            })
    }

    /// `tasks_data_of` for a snapshot one build after `prev`'s: the live tasks are caught up per
    /// changed id (`crate::order::live`) instead of filtered and sorted whole. `before` and `after`
    /// are the tasks tables (live projects', archived projects') `prev` and this one were read
    /// from; `changed` names every task id that build changed. Equal to `tasks_data_of` (tested in
    /// `tests/it/derived_after.rs`).
    #[allow(clippy::too_many_arguments)]
    pub fn tasks_data_after(
        &self,
        prev: &TasksData,
        before: (&Table<Task>, &Table<Task>),
        after: (&Table<Task>, &Table<Task>),
        changed: &HashSet<String>,
        tables: &Arc<TasksTables>,
        user_id: &Uid,
        workspace_id: &Uid,
    ) -> Arc<TasksData> {
        let live = |prev: &Rows<Arc<Task>>, b: &Table<Task>, a: &Table<Task>| {
            if b.ptr_eq(a) {
                prev.clone()
            } else {
                Arc::new(crate::order::live::patch_live(prev, b, a, changed))
            }
        };
        let live_tasks = live(&prev.live_tasks, before.0, after.0);
        let archived_tasks = live(&prev.archived_tasks, before.1, after.1);
        Arc::new(self.assemble(tables, live_tasks, archived_tasks, user_id, workspace_id))
    }

    fn assemble(
        &self,
        tables: &Arc<TasksTables>,
        live_tasks: Rows<Arc<Task>>,
        archived_tasks: Rows<Arc<Task>>,
        user_id: &Uid,
        workspace_id: &Uid,
    ) -> TasksData {
        let queue_rows = self.workspace_queue_rows_of(&tables.queue, workspace_id);
        let my_queue_entries = self.my_queue_entries_of(&queue_rows, user_id);
        let kept = self.workspace_queue_rows_of(&tables.kept, workspace_id);
        let (live, rels) = (live_tasks.clone(), tables.relations.clone());
        let subtasks = {
            let live = live.clone();
            Lazy::new(move || {
                let kept: TaskList = live
                    .iter()
                    .filter(|t| t.status != TaskStatus::Archived)
                    .cloned()
                    .collect();
                subtasks_by_parent(&kept)
            })
        };
        let queued_tasks = {
            let (mine, kept, live) = (my_queue_entries.clone(), kept, live.clone());
            Lazy::new(move || queue_tasks(&mine, &kept, &live))
        };
        TasksData {
            all_buckets: self.all_buckets_of(&tables.buckets, &tables.archived_buckets),
            all_tasks: {
                let (rows, archived) = (tables.tasks.clone(), tables.archived_tasks.clone());
                Lazy::new(move || rows.iter().chain(archived.iter()).cloned().collect())
            },
            live_buckets: self.live_buckets_of(&tables.buckets),
            inbox: self.inbox_of(&tables.buckets, user_id),
            archived_buckets: self.archived_buckets_of(&tables.archived_buckets),
            archived_tasks,
            buckets: self.user_buckets_of(&tables.buckets),
            areas: self.areas_of(&tables.areas),
            statuses: tables.statuses.clone(),
            status_by_id: self.status_by_id_of(&tables.statuses),
            open_task_count_by_bucket: {
                let live = live.clone();
                Lazy::new(move || count_by(&live, |t| t.category().is_open()))
            },
            task_count_by_bucket: {
                let live = live.clone();
                Lazy::new(move || count_by(&live, |t| t.status != TaskStatus::Archived))
            },
            subtask_progress_by_task: {
                let subtasks = subtasks.clone();
                Lazy::new(move || {
                    subtasks
                        .iter()
                        .map(|(id, children)| (id.clone(), subtask_progress(children)))
                        .collect()
                })
            },
            subtasks_by_parent: subtasks,
            blocked_ids: {
                let (live, rels) = (live.clone(), rels.clone());
                Lazy::new(move || blocked_task_ids(&live, &rels))
            },
            blockers_by_task: {
                let (live, rels) = (live.clone(), rels.clone());
                Lazy::new(move || {
                    let by_id = by_id_of(&live);
                    edges_by(
                        &by_id,
                        &rels,
                        |r| &r.blocked_task_id,
                        |r| &r.blocker_task_id,
                    )
                })
            },
            dependents_by_task: {
                let (live, rels) = (live.clone(), rels);
                Lazy::new(move || {
                    let by_id = by_id_of(&live);
                    edges_by(
                        &by_id,
                        &rels,
                        |r| &r.blocker_task_id,
                        |r| &r.blocked_task_id,
                    )
                })
            },
            all_queue_rows: tables.queue.clone(),
            queued_task_ids: self.queued_task_ids_of(&my_queue_entries),
            queue_claims: self.queue_claims_of(&queue_rows, user_id),
            queue_count: {
                let queued = queued_tasks.clone();
                Lazy::new(move || open_queue_count(&queued))
            },
            queued_tasks,
            my_queue_entries,
            live_tasks,
            reminders: tables.reminders.clone(),
            offline: tables.offline,
        }
    }
}

fn by_id_of(rows: &[Arc<Task>]) -> HashMap<String, Arc<Task>> {
    rows.iter().map(|t| (t.id.clone(), t.clone())).collect()
}
