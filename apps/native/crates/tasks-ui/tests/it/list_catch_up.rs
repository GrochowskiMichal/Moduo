//! Step 4 of the native perf plan: the List catches a new snapshot up per changed task
//! (`list/catch_up.rs`); the whole rebuild is the reference. Random runs of store-like snapshots
//! (each counting from the last, naming its changed task ids) go to one TasksUi, and the same
//! snapshots marked "read whole" go to another, with the same picks, cursors, Displays, filters and
//! searches on both. After every step both Lists must hold the very same rows, groups, items,
//! counts, folds, facts and columns.

use crate::list_support;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use list_support::{bucket, clock, inbox_bucket, status};
use moduo_contracts::model::{
    Bucket, ProjectStatus, Section, Task, TaskRelation, TaskWaitingEntry,
};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::display::{tasks_display_base, CompletedMode, OrderDirection};
use moduo_tasks_core::index::TableChanges;
use moduo_tasks_core::order::TaskOrder;
use moduo_tasks_core::table::{ById, Entry, Table};
use moduo_tasks_core::GroupBy;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Changes, Snapshot};
use moduo_tasks_ui::TasksUi;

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
    fn pick<'a, T>(&mut self, xs: &'a [T]) -> &'a T {
        &xs[self.below(xs.len())]
    }
}

/// A table as the store keeps it: rows in `seq` order, a row keeping its `seq` while it stays.
#[derive(Default)]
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
    fn get(&self, id: &str) -> Option<&Arc<Task>> {
        self.rows.iter().find(|(_, r)| r.id == id).map(|(_, r)| r)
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
    fn remove(&mut self, id: &str) -> bool {
        let n = self.rows.len();
        self.rows.retain(|(_, r)| r.id != id);
        n != self.rows.len()
    }
}

const DAYS: [&str; 5] = [
    "2026-10-07T09:00:00Z",
    "2026-10-09T09:00:00Z",
    "2026-10-09T15:00:00Z",
    "2026-10-12T09:00:00Z",
    "2026-11-02T09:00:00Z",
];

fn random_task(rng: &mut Rng, id: usize, ids: &[String], archived: bool) -> Task {
    let status = *rng.pick(&[
        TaskStatus::Todo,
        TaskStatus::Todo,
        TaskStatus::InProgress,
        TaskStatus::Done,
        TaskStatus::Archived,
    ]);
    let bucket = if archived {
        "arch".to_string()
    } else {
        rng.pick(&["inbox-b", "b1", "b1", "b2"]).to_string()
    };
    let maybe = |rng: &mut Rng, p: usize| rng.below(100) < p;
    Task {
        id: format!("t{id}"),
        workspace_id: "w".into(),
        status_id: (bucket == "b1" && maybe(rng, 50))
            .then(|| rng.pick(&["s-todo", "s-doing", "s-done"]).to_string()),
        section_id: (bucket == "b1" && maybe(rng, 50))
            .then(|| Some(rng.pick(&["sec-a", "sec-b"]).to_string())),
        bucket_id: bucket,
        title: format!(
            "{} {}",
            rng.pick(&["Write", "Plan", "ship", "Review", ""]),
            rng.below(12)
        ),
        position: format!("p{}", rng.below(8)),
        status_category: (status == TaskStatus::Todo && maybe(rng, 20))
            .then_some(TaskStatusCategory::Backlog),
        status,
        parent_id: (maybe(rng, 30) && !ids.is_empty()).then(|| rng.pick(ids).clone()),
        assignee_id: maybe(rng, 70).then(|| rng.pick(&["u1", "u1", "u2"]).to_string()),
        priority: maybe(rng, 50).then(|| {
            *rng.pick(&[
                PriorityLevel::High,
                PriorityLevel::Medium,
                PriorityLevel::Low,
            ])
        }),
        due_date: maybe(rng, 40).then(|| rng.pick(&DAYS).to_string()),
        scheduled_at: maybe(rng, 30).then(|| rng.pick(&DAYS).to_string()),
        completed_at: (status == TaskStatus::Done && maybe(rng, 70))
            .then(|| rng.pick(&DAYS).to_string()),
        created_at: rng.pick(&DAYS).to_string(),
        updated_at: rng.pick(&DAYS).to_string(),
        deleted_at: maybe(rng, 8).then(|| DAYS[0].to_string()),
        ..Task::default()
    }
}

/// The workspace around the tasks: never changes, so every snapshot shares it.
struct Around {
    /// The tables no step touches, shared by every snapshot (as the store shares them).
    rest: Snapshot,
    buckets: Arc<Vec<Bucket>>,
    archived_buckets: Arc<Vec<Bucket>>,
    statuses: Arc<Vec<ProjectStatus>>,
    sections: Arc<Vec<Section>>,
    relations: Arc<Vec<TaskRelation>>,
    waiting: Arc<Vec<TaskWaitingEntry>>,
}

fn around() -> Around {
    let mut inbox = inbox_bucket();
    inbox.owner_id = "u1".into();
    let section = |id: &str, name: &str, position: f64| Section {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: "b1".into(),
        name: name.into(),
        position,
        starts_on: None,
        ends_on: None,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let relation = |a: &str, b: &str| TaskRelation {
        id: format!("{a}>{b}"),
        workspace_id: "w".into(),
        blocker_task_id: a.into(),
        blocked_task_id: b.into(),
        created_at: String::new(),
    };
    Around {
        rest: Snapshot::default(),
        buckets: Arc::new(vec![
            inbox,
            bucket("b1", "Acme rebrand"),
            bucket("b2", "Ops"),
        ]),
        archived_buckets: Arc::new(vec![bucket("arch", "Old")]),
        statuses: Arc::new(vec![
            status("s-todo", "b1", TaskStatusCategory::Todo, "Queued"),
            status("s-doing", "b1", TaskStatusCategory::InProgress, "Doing"),
            status("s-done", "b1", TaskStatusCategory::Done, "Shipped"),
        ]),
        sections: Arc::new(vec![
            section("sec-a", "Design", 1.0),
            section("sec-b", "Build", 2.0),
        ]),
        relations: Arc::new(vec![
            relation("t1", "t2"),
            relation("t3", "t4"),
            relation("t5", "t1"),
        ]),
        waiting: Arc::new(vec![TaskWaitingEntry {
            id: "w1".into(),
            workspace_id: "w".into(),
            task_id: "t6".into(),
            kind: moduo_contracts::vocab::TaskWaitingKind::Person,
            reference: None,
            label: None,
            since: String::new(),
            created_by: None,
            updated_at: String::new(),
        }]),
    }
}

fn changes(base: u64, full: bool, changed: &HashSet<String>) -> Changes {
    Changes {
        base,
        full,
        tables: HashMap::from([(
            SyncTable::Tasks,
            TableChanges {
                full: false,
                upserted: changed.clone(),
                removed: HashSet::new(),
            },
        )]),
        before: None,
    }
}

/// Snapshot `rev`, naming every task changed since the store last published (`base`), and what
/// that published snapshot had changed (`before`).
fn snapshot(
    a: &Around,
    live: &Store,
    archived: &Store,
    (rev, base): (u64, u64),
    changed: &HashSet<String>,
    before: &Option<Arc<Changes>>,
) -> Snapshot {
    let changes = Changes {
        before: before.clone(),
        ..changes(base, rev == 1, changed)
    };
    Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: live.table(),
        archived_tasks: archived.table(),
        buckets: a.buckets.clone(),
        archived_buckets: a.archived_buckets.clone(),
        statuses: a.statuses.clone(),
        sections: a.sections.clone(),
        relations: a.relations.clone(),
        waiting: a.waiting.clone(),
        rev,
        store: 1,
        changes: Arc::new(changes),
        ..a.rest.clone()
    }
    .indexed()
}

/// The same snapshot, read whole (no step to follow).
fn whole(s: &Snapshot) -> Snapshot {
    Snapshot {
        changes: Arc::new(Changes::default()),
        ..s.clone()
    }
}

fn both(a: &mut TasksUi, b: &mut TasksUi, f: impl Fn(&mut TasksUi)) {
    a.act(&f);
    b.act(&f);
}

/// Runs one seed; answers how many snapshots the List caught up per change.
fn run(seed: u64) -> usize {
    let mut rng = Rng(seed * 2_654_435_761 + 7);
    let a = around();
    let (mut live, mut archived) = (Store::default(), Store::default());
    let mut ids: Vec<String> = Vec::new();
    for i in 0..40 {
        let arch = i % 9 == 8;
        let t = random_task(&mut rng, i, &ids, arch);
        ids.push(t.id.clone());
        if arch {
            archived.upsert(t);
        } else {
            live.upsert(t);
        }
    }
    let mut next_id = 40;
    let (mut inc, mut full) = (
        TasksUi::new("w", None, None, clock()),
        TasksUi::new("w", None, None, clock()),
    );
    let people = HashMap::from([
        ("u1".to_string(), "Ola Nowak".to_string()),
        ("u2".to_string(), "Ben Ray".to_string()),
    ]);
    inc.set_people(people.clone());
    full.set_people(people);
    let mut rev = 1;
    let first = Arc::new(snapshot(
        &a,
        &live,
        &archived,
        (rev, 0),
        &HashSet::new(),
        &None,
    ));
    // As the store does: changes pile up from the last snapshot published until the next, and
    // the one published keeps its own for a reader that missed it.
    let (mut published, mut pending) = (rev, HashSet::new());
    let mut before: Option<Arc<Changes>> = None;
    inc.set_snapshot(first.clone());
    full.set_snapshot(Arc::new(whole(&first)));
    let places = ["all", "mine", "inbox", "b1", "b2", "arch"];
    both(&mut inc, &mut full, |t| t.pick("all"));
    for step in 0..60 {
        // The person, now and then: another place, the cursor, Display, filters, search.
        match rng.below(10) {
            0 => {
                let p = rng.pick(&places).to_string();
                both(&mut inc, &mut full, |t| t.pick(&p));
            }
            1 | 2 => {
                // Often a listed row (an arrow key's move), else any task or none.
                let order = inc.list.order();
                let id = match rng.below(4) {
                    0 => None,
                    1 => Some(rng.pick(&ids).clone()),
                    _ if !order.is_empty() => Some(rng.pick(&order).clone()),
                    _ => None,
                };
                both(&mut inc, &mut full, |t| t.select(id.clone()));
                // A move that laid nothing out again left the items a fresh layout gives.
                let kept = inc.list.model_dump();
                inc.act(|t| t.list.force_relayout(&t.ctx));
                assert_eq!(
                    kept,
                    inc.list.model_dump(),
                    "seed {seed} step {step}: cursor {id:?}"
                );
            }
            7 => {
                // Fold or unfold a group, open a Backlog line or a parent's subtasks.
                let keys = inc.list.group_keys();
                if !keys.is_empty() {
                    let key = rng.pick(&keys).clone();
                    match rng.below(3) {
                        0 => both(&mut inc, &mut full, |t| {
                            t.list.toggle_fold(&key, &t.ctx, &mut t.out)
                        }),
                        1 => both(&mut inc, &mut full, |t| t.list.toggle_backlog(&key, &t.ctx)),
                        _ => {
                            let id = rng.pick(&ids).clone();
                            both(&mut inc, &mut full, |t| t.list.toggle_expand(&id, &t.ctx));
                        }
                    }
                }
            }
            3 => {
                let mut d = tasks_display_base();
                d.group = *rng.pick(&[
                    GroupBy::None,
                    GroupBy::Status,
                    GroupBy::Bucket,
                    GroupBy::Priority,
                    GroupBy::Date,
                    GroupBy::Section,
                    GroupBy::Assignee,
                ]);
                d.order = *rng.pick(&[
                    TaskOrder::Manual,
                    TaskOrder::Title,
                    TaskOrder::Due,
                    TaskOrder::Priority,
                    TaskOrder::Created,
                    TaskOrder::Status,
                ]);
                d.order_dir = *rng.pick(&[OrderDirection::Asc, OrderDirection::Desc]);
                d.completed = *rng.pick(&[
                    CompletedMode::Hidden,
                    CompletedMode::All,
                    CompletedMode::Week,
                ]);
                both(&mut inc, &mut full, |t| {
                    let place = t.place().to_string();
                    t.list.set_display(&place, d.clone(), &t.ctx, &mut t.out)
                });
            }
            4 => both(&mut inc, &mut full, |t| t.list.toggle_done_shown(&t.ctx)),
            5 => {
                let q = rng.pick(&["", "", "plan", "Write 1", "s"]).to_string();
                both(&mut inc, &mut full, |t| {
                    t.list.set_query(&q, &t.ctx, &mut t.out)
                });
            }
            6 => {
                let (dim, value) = *rng.pick(&[
                    ("priority", "high"),
                    ("priority", "none"),
                    ("assignee", "u1"),
                ]);
                both(&mut inc, &mut full, |t| {
                    t.list.toggle_filter(dim, value, &t.ctx)
                });
            }
            8 => {
                // The clock: a minute, an hour or a day on (a quiet minute moves no fact).
                let step = *rng.pick(&[1i64, 1, 60, 60 * 24]);
                let now = inc
                    .ctx
                    .clock
                    .now
                    .checked_add(jiff::Span::new().minutes(step))
                    .unwrap();
                let c = moduo_tasks_ui::words::Clock { now, hour12: true };
                inc.set_clock(c.clone());
                full.set_clock(c);
            }
            _ => {}
        }
        let changed = store_step(&mut rng, &mut live, &mut archived, &mut ids, &mut next_id);
        rev += 1;
        pending.extend(changed);
        let snap = Arc::new(snapshot(
            &a,
            &live,
            &archived,
            (rev, published),
            &pending,
            &before,
        ));
        if rng.below(2) == 0 {
            before = Some(Arc::new(changes(published, false, &pending)));
            (published, pending) = (rev, HashSet::new());
        }
        // The window misses a snapshot now and then (it reads the latest when it wakes).
        if rng.below(6) == 0 {
            continue;
        }
        inc.set_snapshot(snap.clone());
        full.set_snapshot(Arc::new(whole(&snap)));
        inc.flush();
        full.flush();
        assert_eq!(
            inc.cursor(),
            full.cursor(),
            "seed {seed} step {step}: the cursor"
        );
        let (x, y) = (inc.list.model_dump(), full.list.model_dump());
        compare(&x, &y, seed, step, inc.place());
    }
    assert_eq!(full.list.catch_ups(), 0, "the reference never catches up");
    inc.list.catch_ups()
}

fn compare(x: &str, y: &str, seed: u64, step: usize, place: &str) {
    if x != y {
        let diff: Vec<String> = x
            .lines()
            .zip(y.lines())
            .filter(|(p, q)| p != q)
            .take(6)
            .map(|(p, q)| format!("caught up: {p}\nwhole:     {q}"))
            .collect();
        panic!(
            "seed {seed} step {step} (place {place}):\n{}",
            diff.join("\n")
        );
    }
}

/// The store: one to four tasks change, come or go. Answers the ids changed.
fn store_step(
    rng: &mut Rng,
    live: &mut Store,
    archived: &mut Store,
    ids: &mut Vec<String>,
    next_id: &mut usize,
) -> HashSet<String> {
    // The store: one to four tasks change, come or go.
    let mut changed = HashSet::new();
    for _ in 0..1 + rng.below(4) {
        match rng.below(8) {
            0 => {
                let id = format!("t{}", *next_id);
                *next_id += 1;
                let n: usize = id[1..].parse().unwrap();
                live.upsert(random_task(rng, n, ids, false));
                ids.push(id.clone());
                changed.insert(id);
            }
            1 => {
                let id = rng.pick(ids).clone();
                live.remove(&id);
                archived.remove(&id);
                changed.insert(id);
            }
            _ => {
                let id = rng.pick(ids).clone();
                let n: usize = id[1..].parse().unwrap();
                let in_archive = archived.get(&id).is_some();
                let mut t = random_task(rng, n, ids, in_archive);
                // Most edits touch one field of the row as it was.
                if let Some(old) = live.get(&id).or_else(|| archived.get(&id)) {
                    if rng.below(3) > 0 {
                        let mut keep = old.to_owned_row();
                        match rng.below(6) {
                            0 => keep.title = t.title.clone(),
                            1 => keep.status = t.status,
                            2 => keep.position = t.position.clone(),
                            3 => keep.parent_id = t.parent_id.clone(),
                            4 => keep.priority = t.priority,
                            _ => keep.deleted_at = t.deleted_at.clone(),
                        }
                        t = keep;
                    }
                }
                if in_archive {
                    archived.upsert(t);
                } else {
                    live.upsert(t);
                }
                changed.insert(id);
            }
        }
    }
    changed
}

/// The Board on random places and groupings, fed the same runs: a snapshot that moved no card
/// keeps the columns, and only the cards it may have moved read their facts again.
fn run_board(seed: u64) {
    use moduo_tasks_core::display::{BoardGroupBy, BoardLanes, TaskLayout};
    let mut rng = Rng(seed * 40_503 + 11);
    let a = around();
    let (mut live, mut archived) = (Store::default(), Store::default());
    let mut ids: Vec<String> = Vec::new();
    for i in 0..40 {
        let arch = i % 9 == 8;
        let t = random_task(&mut rng, i, &ids, arch);
        ids.push(t.id.clone());
        if arch {
            archived.upsert(t);
        } else {
            live.upsert(t);
        }
    }
    let mut next_id = 40;
    let (mut inc, mut full) = (
        TasksUi::new("w", None, None, clock()),
        TasksUi::new("w", None, None, clock()),
    );
    let mut rev = 1;
    let first = Arc::new(snapshot(
        &a,
        &live,
        &archived,
        (rev, 0),
        &HashSet::new(),
        &None,
    ));
    inc.set_snapshot(first.clone());
    full.set_snapshot(Arc::new(whole(&first)));
    let (mut published, mut pending) = (rev, HashSet::new());
    let mut before: Option<Arc<Changes>> = None;
    let places = ["all", "mine", "inbox", "b1", "b2", "arch"];
    let board = |t: &mut TasksUi, group: BoardGroupBy, lanes: BoardLanes| {
        let mut d = tasks_display_base();
        d.layout = TaskLayout::Board;
        d.board_group = group;
        d.board_lanes = lanes;
        let place = t.place().to_string();
        t.reply(moduo_tasks_ui::Reply::Display {
            place,
            display: Some(d),
        });
        t.act(|t| t.out.request(moduo_tasks_ui::UiRequest::DisplayChanged));
    };
    for step in 0..50 {
        if step == 0 || rng.below(8) == 0 {
            let p = rng.pick(&places).to_string();
            let group = *rng.pick(&[
                BoardGroupBy::Status,
                BoardGroupBy::Section,
                BoardGroupBy::Assignee,
                BoardGroupBy::Priority,
                BoardGroupBy::Bucket,
            ]);
            let lanes = *rng.pick(&[BoardLanes::None, BoardLanes::Priority, BoardLanes::Assignee]);
            for t in [&mut inc, &mut full] {
                t.act(|t| t.pick(&p));
                board(t, group, lanes);
            }
        }
        let changed = store_step(&mut rng, &mut live, &mut archived, &mut ids, &mut next_id);
        rev += 1;
        pending.extend(changed);
        let snap = Arc::new(snapshot(
            &a,
            &live,
            &archived,
            (rev, published),
            &pending,
            &before,
        ));
        if rng.below(2) == 0 {
            before = Some(Arc::new(changes(published, false, &pending)));
            (published, pending) = (rev, HashSet::new());
        }
        inc.set_snapshot(snap.clone());
        full.set_snapshot(Arc::new(whole(&snap)));
        compare(
            &inc.board.model_dump(),
            &full.board.model_dump(),
            seed,
            step,
            inc.place(),
        );
    }
}

#[test]
fn a_caught_up_board_equals_a_whole_rebuild() {
    for seed in 1..=40 {
        run_board(seed);
    }
}

#[test]
fn a_caught_up_list_equals_a_whole_rebuild() {
    let caught: usize = (1..=60).map(run).sum();
    // Most of the 3,600 snapshots go the catch-up's way (the rest follow a change of query).
    eprintln!("caught up {caught} snapshots");
    assert!(caught > 1_500, "only {caught} snapshots were caught up");
}
