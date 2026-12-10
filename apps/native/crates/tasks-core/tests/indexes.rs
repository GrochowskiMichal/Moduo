//! Step 3 of the native perf plan: every index caught up per changed id (`apply`) equals the one
//! built whole (`rebuild`) after any run of upserts, removes and whole reads, and its reads answer
//! what a scan of the lists answers (the code the views ran before the indexes).

use std::sync::Arc;

use jiff::Timestamp;
use moduo_contracts::model::{Tag, TagLink, Task, TaskQueueEntry, TaskRelation, TaskWaitingEntry};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory, TaskWaitingKind};
use moduo_tasks_core::index::{is_live, Changes, TableChanges, Tables, TaskIndexes};
use moduo_tasks_core::is_drifted;
use moduo_tasks_core::subtasks::blocked_task_ids;
use moduo_tasks_core::table::{Entry, RowId, Table};

/// A small deterministic generator (no dependency for one test).
struct Lcg(u64);

impl Lcg {
    fn next(&mut self, n: u64) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) % n
    }
}

/// One table as the store keeps it: rows in order, each with its `seq`.
struct Rows<T> {
    rows: Vec<(u64, Arc<T>)>,
    next: u64,
    changes: TableChanges,
}

impl<T: RowId> Rows<T> {
    fn new() -> Self {
        Self {
            rows: Vec::new(),
            next: 0,
            changes: TableChanges::default(),
        }
    }

    fn upsert(&mut self, row: T) {
        let id = row.row_id().to_string();
        match self.rows.iter_mut().find(|(_, r)| r.row_id() == id) {
            Some(slot) => slot.1 = Arc::new(row),
            None => {
                self.rows.push((self.next, Arc::new(row)));
                self.next += 1;
            }
        }
        self.changes.removed.remove(&id);
        self.changes.upserted.insert(id);
    }

    fn remove(&mut self, id: &str) {
        self.rows.retain(|(_, r)| r.row_id() != id);
        self.changes.upserted.remove(id);
        self.changes.removed.insert(id.to_string());
    }

    /// A whole read that changed nothing it says by id.
    fn whole(&mut self) {
        self.changes.full = true;
    }

    fn table(&self) -> Table<T> {
        let list = self.rows.iter().map(|(_, r)| r.clone()).collect();
        let by_id = self
            .rows
            .iter()
            .map(|(s, r)| {
                (
                    Arc::from(r.row_id()),
                    Entry {
                        seq: *s,
                        row: r.clone(),
                    },
                )
            })
            .collect();
        Table::from_parts(Arc::new(list), by_id)
    }

    fn take(&mut self) -> Option<TableChanges> {
        let c = std::mem::take(&mut self.changes);
        (c.full || !c.upserted.is_empty() || !c.removed.is_empty()).then_some(c)
    }
}

const NOW: &str = "2026-10-20T12:00:00Z";

fn id(g: &mut Lcg, prefix: &str) -> String {
    format!("{prefix}{}", g.next(10))
}

fn task(g: &mut Lcg) -> Task {
    let pick = |g: &mut Lcg, xs: &[&str]| xs[g.next(xs.len() as u64) as usize].to_string();
    let category = [
        TaskStatusCategory::Todo,
        TaskStatusCategory::InProgress,
        TaskStatusCategory::Done,
        TaskStatusCategory::Backlog,
        TaskStatusCategory::WontDo,
    ][g.next(5) as usize];
    let status = match category {
        TaskStatusCategory::Done => TaskStatus::Done,
        TaskStatusCategory::WontDo => TaskStatus::Archived,
        _ => TaskStatus::Todo,
    };
    let parent = match g.next(3) {
        0 => None,
        1 => Some(String::new()),
        _ => Some(id(g, "t")),
    };
    Task {
        id: id(g, "t"),
        bucket_id: pick(g, &["inbox", "p1", "p2"]),
        parent_id: parent,
        assignee_id: [None, Some("me".to_string()), Some("you".to_string())][g.next(3) as usize]
            .clone(),
        status,
        status_category: Some(category),
        scheduled_at: [
            None,
            Some("2026-10-19T09:00:00Z"),
            Some("2026-10-21T09:00:00Z"),
        ][g.next(3) as usize]
            .map(String::from),
        position: pick(g, &["a", "b", "c"]),
        deleted_at: [None, None, Some("2026-10-18T00:00:00Z")][g.next(3) as usize]
            .map(String::from),
        ..Task::default()
    }
}

fn link(g: &mut Lcg) -> TagLink {
    TagLink {
        id: id(g, "l"),
        workspace_id: "ws".into(),
        tag_id: id(g, "g"),
        entity_type: if g.next(5) == 0 { "project" } else { "task" }.into(),
        entity_id: id(g, "t"),
        created_at: NOW.into(),
    }
}

fn relation(g: &mut Lcg) -> TaskRelation {
    TaskRelation {
        id: id(g, "r"),
        workspace_id: "ws".into(),
        blocker_task_id: id(g, "t"),
        blocked_task_id: id(g, "t"),
        created_at: NOW.into(),
    }
}

fn waiting(g: &mut Lcg) -> TaskWaitingEntry {
    TaskWaitingEntry {
        id: id(g, "w"),
        workspace_id: "ws".into(),
        task_id: id(g, "t"),
        kind: TaskWaitingKind::normalize("person"),
        reference: None,
        label: None,
        since: NOW.into(),
        created_by: None,
        updated_at: NOW.into(),
    }
}

fn queue(g: &mut Lcg) -> TaskQueueEntry {
    TaskQueueEntry {
        id: id(g, "q"),
        workspace_id: "ws".into(),
        user_id: "me".into(),
        task_id: id(g, "t"),
        position: "a".into(),
        queued_at: NOW.into(),
        updated_at: NOW.into(),
    }
}

fn tags() -> Table<Tag> {
    (0..10)
        .map(|i| Tag {
            id: format!("g{i}"),
            workspace_id: "ws".into(),
            owner_id: "me".into(),
            name: format!("tag {i}"),
            color: None,
            created_at: NOW.into(),
            updated_at: NOW.into(),
            deleted_at: (i % 4 == 0).then(|| NOW.to_string()),
        })
        .collect()
}

/// The reads against a scan of the lists, as the views computed them before the indexes.
fn reads_match(ix: &TaskIndexes, t: &Tables, tags: &Table<Tag>, step: usize) {
    let now: Timestamp = NOW.parse().unwrap();
    let live: Vec<Arc<Task>> = t.tasks.iter().filter(|x| is_live(x)).cloned().collect();
    let blocked = blocked_task_ids(
        &live,
        &t.relations
            .iter()
            .map(|r| (**r).clone())
            .collect::<Vec<_>>(),
    );
    let progress = moduo_tasks_core::derived::TasksSelectors::default()
        .subtask_progress_by_task_of(&Arc::new(live.clone()));
    for n in 0..10 {
        let tid = format!("t{n}");
        assert_eq!(
            ix.subtask_progress_of(&tid, t.tasks),
            progress.get(&tid).copied(),
            "step {step}: progress of {tid}"
        );
        let names: Vec<String> = t
            .tag_links
            .iter()
            .filter(|l| l.entity_type == "task" && l.entity_id == tid)
            .filter_map(|l| {
                tags.iter()
                    .find(|g| g.id == l.tag_id && g.deleted_at.is_none())
            })
            .map(|g| g.name.clone())
            .collect();
        assert_eq!(
            ix.tag_names(&tid, tags),
            names,
            "step {step}: tags of {tid}"
        );
        let waits = t.waiting.iter().any(|w| w.task_id == tid);
        assert_eq!(ix.is_waiting(&tid), waits, "step {step}: waiting {tid}");
        assert_eq!(
            ix.is_blocked(&tid, t.tasks),
            blocked.contains(&tid),
            "step {step}: blocked {tid}"
        );
        let mut kids: Vec<&Arc<Task>> = t
            .tasks
            .iter()
            .filter(|x| x.parent_id.as_deref() == Some(tid.as_str()) && x.id != tid)
            .collect();
        kids.sort_by(|a, b| a.position.cmp(&b.position));
        let got: Vec<&str> = ix.children_of(&tid).map(|x| x.id.as_str()).collect();
        let want: Vec<&str> = kids.iter().map(|x| x.id.as_str()).collect();
        assert_eq!(got, want, "step {step}: children of {tid}");
        let queued: Vec<&str> = t
            .queue
            .iter()
            .filter(|q| q.task_id == tid)
            .map(|q| q.id.as_str())
            .collect();
        let got: Vec<&str> = ix.queue_of(&tid).map(|q| q.id.as_str()).collect();
        assert_eq!(got, queued, "step {step}: queue of {tid}");
    }
    for b in ["inbox", "p1", "p2"] {
        let open = live
            .iter()
            .filter(|x| x.bucket_id == b && x.category().is_open())
            .count();
        assert_eq!(ix.open_in(b), open, "step {step}: open in {b}");
        let drift = live
            .iter()
            .filter(|x| x.bucket_id == b && is_drifted(x, now))
            .count();
        assert_eq!(ix.drift_in(b, now), drift, "step {step}: drift in {b}");
        let all = live.iter().filter(|x| x.bucket_id == b).count();
        assert_eq!(ix.by_bucket.len_of(b), all, "step {step}: tasks in {b}");
    }
    for who in ["me", "you"] {
        let want: Vec<&str> = t
            .tasks
            .iter()
            .filter(|x| x.assignee_id.as_deref() == Some(who))
            .map(|x| x.id.as_str())
            .collect();
        let got: Vec<&str> = ix.assigned_to(who).map(|x| x.id.as_str()).collect();
        assert_eq!(got, want, "step {step}: assigned to {who}");
    }
}

fn run(seed: u64) {
    let mut g = Lcg(seed);
    let (mut tasks, mut links, mut rels, mut waits, mut queue_rows) = (
        Rows::new(),
        Rows::new(),
        Rows::new(),
        Rows::new(),
        Rows::new(),
    );
    let tags = tags();
    let mut ix: Option<TaskIndexes> = None;
    for step in 0..300 {
        // A few changes per build, across the tables.
        for _ in 0..=g.next(3) {
            match g.next(12) {
                0..=3 => tasks.upsert(task(&mut g)),
                4 => tasks.remove(&id(&mut g, "t")),
                5 => links.upsert(link(&mut g)),
                6 => links.remove(&id(&mut g, "l")),
                7 => rels.upsert(relation(&mut g)),
                8 => waits.upsert(waiting(&mut g)),
                9 => queue_rows.upsert(queue(&mut g)),
                10 => match g.next(3) {
                    0 => rels.remove(&id(&mut g, "r")),
                    1 => waits.remove(&id(&mut g, "w")),
                    _ => queue_rows.remove(&id(&mut g, "q")),
                },
                _ => match g.next(5) {
                    0 => tasks.whole(),
                    1 => links.whole(),
                    2 => rels.whole(),
                    3 => waits.whole(),
                    _ => queue_rows.whole(),
                },
            }
        }
        let (tt, lt, rt, wt, qt) = (
            tasks.table(),
            links.table(),
            rels.table(),
            waits.table(),
            queue_rows.table(),
        );
        let t = Tables {
            tasks: &tt,
            tag_links: &lt,
            relations: &rt,
            waiting: &wt,
            queue: &qt,
        };
        let (c1, c2, c3, c4, c5) = (
            tasks.take(),
            links.take(),
            rels.take(),
            waits.take(),
            queue_rows.take(),
        );
        let ch = Changes {
            full: false,
            tasks: c1.as_ref(),
            tag_links: c2.as_ref(),
            relations: c3.as_ref(),
            waiting: c4.as_ref(),
            queue: c5.as_ref(),
        };
        let applied = match ix.as_mut() {
            Some(ix) => {
                ix.apply(&ch, &t);
                ix
            }
            None => ix.insert(TaskIndexes::rebuild(&t)),
        };
        assert_eq!(
            *applied,
            TaskIndexes::rebuild(&t),
            "step {step}: apply == rebuild"
        );
        reads_match(applied, &t, &tags, step);
    }
}

#[test]
fn indexes_applied_per_id_equal_ones_built_whole() {
    for seed in 1..=12 {
        run(seed);
    }
}

#[test]
fn a_snapshot_shares_its_index_maps() {
    let rows: Table<Task> = vec![Task {
        id: "t1".into(),
        parent_id: Some("t0".into()),
        ..Task::default()
    }]
    .into();
    let (links, rels, waits, queue) = (
        Table::default(),
        Table::default(),
        Table::default(),
        Table::default(),
    );
    let t = Tables {
        tasks: &rows,
        tag_links: &links,
        relations: &rels,
        waiting: &waits,
        queue: &queue,
    };
    let ix = TaskIndexes::rebuild(&t);
    let copy = ix.clone();
    let a: Vec<*const Task> = ix.children_of("t0").map(Arc::as_ptr).collect();
    let b: Vec<*const Task> = copy.children_of("t0").map(Arc::as_ptr).collect();
    assert_eq!(a, b, "a clone shares the rows");
    assert_eq!(
        a,
        vec![Arc::as_ptr(rows.get("t1").unwrap())],
        "the index holds the table's row"
    );
}
