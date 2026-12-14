//! Step 4 of the native perf plan: `TasksSelectors::tasks_data_after` catches the live tasks up
//! per changed id (`order::live::patch_live`); `tasks_data_of` (filter and sort whole) is the
//! reference. Random change runs over two tables (live and archived projects') must give the same
//! lists, row for row, after every step.

use std::collections::HashSet;
use std::sync::Arc;

use moduo_tasks_core::derived::{TasksSelectors, TasksTables};
use moduo_tasks_core::table::{ById, Entry, Table};
use moduo_tasks_core::Task;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}

/// A table as the store keeps it: rows in `seq` order; a row keeps its `seq` while it stays.
#[derive(Default, Clone)]
struct Store {
    rows: Vec<(u64, Arc<Task>)>,
    next: u64,
}

impl Store {
    fn table(&self) -> Table<Task> {
        let rows: Vec<Arc<Task>> = self.rows.iter().map(|(_, t)| t.clone()).collect();
        let by_id: ById<Task> = self
            .rows
            .iter()
            .map(|(seq, t)| {
                (
                    Arc::from(t.id.as_str()),
                    Entry {
                        seq: *seq,
                        row: t.clone(),
                    },
                )
            })
            .collect();
        Table::from_parts(Arc::new(rows), by_id)
    }

    fn upsert(&mut self, t: Task) {
        match self.rows.iter_mut().find(|(_, r)| r.id == t.id) {
            Some(slot) => slot.1 = Arc::new(t),
            None => {
                self.next += 1;
                self.rows.push((self.next, Arc::new(t)));
            }
        }
    }

    fn remove(&mut self, id: &str) {
        self.rows.retain(|(_, r)| r.id != id);
    }
}

fn task(rng: &mut Rng, id: usize) -> Task {
    Task {
        id: format!("t{id}"),
        workspace_id: "w1".into(),
        bucket_id: format!("b{}", rng.below(3)),
        title: format!("Task {id}"),
        // Few positions, so ties (kept in the table's order) are common.
        position: format!("p{}", rng.below(6)),
        deleted_at: (rng.below(5) == 0).then(|| "2026-10-01T00:00:00Z".to_string()),
        ..Task::default()
    }
}

fn tables_of(live: &Table<Task>, archived: &Table<Task>) -> Arc<TasksTables> {
    Arc::new(TasksTables {
        tasks: live.rows().clone(),
        archived_tasks: archived.rows().clone(),
        ..TasksTables::default()
    })
}

fn ids(rows: &[Arc<Task>]) -> Vec<String> {
    rows.iter().map(|t| t.id.clone()).collect()
}

#[test]
fn caught_up_live_tasks_equal_the_whole_sort() {
    for seed in 1..40u64 {
        let mut rng = Rng(seed * 7919 + 1);
        let (mut live, mut archived) = (Store::default(), Store::default());
        for i in 0..30 {
            let t = task(&mut rng, i);
            if rng.below(4) == 0 {
                archived.upsert(t);
            } else {
                live.upsert(t);
            }
        }
        let selectors = TasksSelectors::default();
        let user = Some("u-me".to_string());
        let ws = Some("w1".to_string());
        let (mut lt, mut at) = (live.table(), archived.table());
        let mut data = selectors.tasks_data_of(&tables_of(&lt, &at), &user, &ws);
        for _step in 0..40 {
            let mut changed = HashSet::new();
            for _ in 0..1 + rng.below(4) {
                let id = rng.below(40);
                let name = format!("t{id}");
                changed.insert(name.clone());
                match rng.below(6) {
                    0 => {
                        live.remove(&name);
                        archived.remove(&name);
                    }
                    // A project archived or brought back: the row moves between the tables.
                    1 => {
                        live.remove(&name);
                        archived.upsert(task(&mut rng, id));
                    }
                    2 => {
                        archived.remove(&name);
                        live.upsert(task(&mut rng, id));
                    }
                    _ => {
                        if archived.rows.iter().any(|(_, r)| r.id == name) {
                            archived.upsert(task(&mut rng, id));
                        } else {
                            live.upsert(task(&mut rng, id));
                        }
                    }
                }
            }
            let (nl, na) = (live.table(), archived.table());
            let tables = tables_of(&nl, &na);
            let next = selectors.tasks_data_after(
                &data,
                (&lt, &at),
                (&nl, &na),
                &changed,
                &tables,
                &user,
                &ws,
            );
            let whole = TasksSelectors::default().tasks_data_of(&tables, &user, &ws);
            assert_eq!(ids(&next.live_tasks), ids(&whole.live_tasks), "seed {seed}");
            assert_eq!(
                ids(&next.archived_tasks),
                ids(&whole.archived_tasks),
                "seed {seed}"
            );
            for (a, b) in next.live_tasks.iter().zip(whole.live_tasks.iter()) {
                assert!(Arc::ptr_eq(a, b), "the table's own rows, seed {seed}");
            }
            (lt, at, data) = (nl, na, next);
        }
    }
}

#[test]
fn unread_maps_cost_nothing_and_read_the_same() {
    let mut rng = Rng(99);
    let mut live = Store::default();
    for i in 0..20 {
        let mut t = task(&mut rng, i);
        t.parent_id = (i > 3).then(|| format!("t{}", rng.below(4)));
        live.upsert(t);
    }
    let t = live.table();
    let tables = tables_of(&t, &Table::default());
    let s = TasksSelectors::default();
    let data = s.tasks_data_of(&tables, &None, &None);
    assert!(!data.subtasks_by_parent.is_ready());
    assert!(!data.subtask_progress_by_task.is_ready());
    let reference = s.subtasks_by_parent_of(&data.live_tasks);
    assert_eq!(data.subtasks_by_parent.len(), reference.len());
    for (k, v) in reference.iter() {
        assert_eq!(ids(&data.subtasks_by_parent[k]), ids(v));
    }
    assert!(data.subtasks_by_parent.is_ready());
}
