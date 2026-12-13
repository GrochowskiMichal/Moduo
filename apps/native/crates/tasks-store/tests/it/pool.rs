//! Steps 2 and 3 of the native perf plan: the snapshot is assembled from converted rows, redone
//! per changed id, and its indexes are caught up per changed id. After any run of live rows,
//! deletes, answers, overlays and archived projects it must equal the snapshot built from scratch
//! over the same rows (the indexes too: `apply` against `rebuild`, end to end), and its `changes`
//! must name every row that differs from the snapshot last published.

use crate::support;

use std::collections::HashMap;
use std::sync::Arc;

use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, Overlay, Snapshot, Timing};
use serde_json::{json, Value};
use support::*;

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

fn stamp(n: u64) -> String {
    format!(
        "2026-10-20T{:02}:{:02}:{:02}.000000+00:00",
        10 + n / 3600,
        (n / 60) % 60,
        n % 60
    )
}

fn waiting_row(id: &str, task_id: &str, updated_at: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "task_id": task_id, "kind": "person", "ref": null,
        "label": null, "since": updated_at, "created_by": ME, "created_at": updated_at,
        "updated_at": updated_at,
    })
}

fn same_lists(a: &Snapshot, b: &Snapshot, step: usize) {
    assert_eq!(a.tasks, b.tasks, "step {step}: tasks");
    assert_eq!(
        a.archived_tasks, b.archived_tasks,
        "step {step}: archived tasks"
    );
    assert_eq!(a.buckets, b.buckets, "step {step}: projects");
    assert_eq!(
        a.archived_buckets, b.archived_buckets,
        "step {step}: archived projects"
    );
    assert_eq!(a.queue, b.queue, "step {step}: queue");
    assert_eq!(a.tag_links, b.tag_links, "step {step}: tag links");
    assert_eq!(a.relations, b.relations, "step {step}: relations");
    assert_eq!(a.waiting, b.waiting, "step {step}: waiting");
    assert_eq!(a.indexes, b.indexes, "step {step}: indexes");
    // Every task is shared, never copied: the by-id rows are the list's.
    for t in a.tasks.iter() {
        let by_id = a.tasks.get(&t.id).expect("every listed task is by id");
        assert!(Arc::ptr_eq(t, by_id), "step {step}: {} shared", t.id);
    }
    assert_eq!(a.tasks.by_id().len(), a.tasks.len(), "step {step}: by id");
    assert_eq!(
        a.comment_counts, b.comment_counts,
        "step {step}: comment counts"
    );
}

fn tasks_by_id(s: &Snapshot) -> HashMap<String, Arc<moduo_contracts::model::Task>> {
    s.tasks
        .iter()
        .chain(s.archived_tasks.iter())
        .map(|t| (t.id.clone(), t.clone()))
        .collect()
}

/// Every task that differs between the published snapshot and `now` is named in `now.changes`.
fn changes_cover(published: &Snapshot, now: &Snapshot, step: usize) {
    if Arc::ptr_eq(&published.changes, &now.changes) && published.rev == now.rev {
        return;
    }
    assert_eq!(
        now.changes.base, published.rev,
        "step {step}: changes count from the last publish"
    );
    if now.changes.rebuild(SyncTable::Tasks) {
        return;
    }
    let (old, new) = (tasks_by_id(published), tasks_by_id(now));
    let t = now.changes.tables.get(&SyncTable::Tasks);
    for id in old.keys().chain(new.keys()) {
        if old.get(id) == new.get(id) {
            continue;
        }
        let named = t.is_some_and(|t| t.upserted.contains(id) || t.removed.contains(id));
        assert!(named, "step {step}: task {id} changed but isn't in changes");
    }
}

fn run(seed: u64, timing: Timing) {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let store = new_store(&server, &copies, timing);
    let mut g = Lcg(seed);
    let mut clock = 1;
    let mut writes = Vec::new();
    let (mut seen_waiting, mut seen_children, mut seen_blockers) = (false, false, false);
    store.apply_live(SyncTable::Buckets, LiveChange::Upsert(project("p1")));
    store.apply_live(SyncTable::Buckets, LiveChange::Upsert(project("p2")));
    for step in 0..400 {
        clock += 1;
        let k = g.next(12);
        let id = format!("t{k}");
        let bucket = ["inbox", "p1", "p2"][g.next(3) as usize];
        // What the indexes file by: a parent, an assignee, a category, a scheduled time, a place.
        let parent = match g.next(4) {
            0 => Value::Null,
            n => json!(format!("t{}", g.next(12) + n - 1)),
        };
        let assignee = [json!(ME), json!("u2"), Value::Null][g.next(3) as usize].clone();
        let category = ["todo", "in_progress", "done", "backlog"][g.next(4) as usize];
        let scheduled = match g.next(3) {
            0 => Value::Null,
            1 => json!("2026-10-01T09:00:00Z"),
            _ => json!("2026-12-31T09:00:00Z"),
        };
        let position = format!("a{}", g.next(4));
        let row = |title: String| {
            with(
                task(&id),
                json!({
                    "title": title, "bucket_id": bucket, "updated_at": stamp(clock),
                    "parent_id": parent, "assignee_id": assignee, "status_category": category,
                    "scheduled_at": scheduled, "position": position,
                }),
            )
        };
        match g.next(16) {
            0..=2 => store.apply_live(SyncTable::Tasks, LiveChange::Upsert(row(format!("{step}")))),
            3 => store.apply_live(
                SyncTable::Tasks,
                LiveChange::Upsert(with(
                    row("gone".into()),
                    json!({"deleted_at": stamp(clock)}),
                )),
            ),
            4 => store.apply_live(SyncTable::Tasks, LiveChange::Delete(id.clone())),
            5 => {
                let archived: Value = if g.next(2) == 0 {
                    json!(stamp(clock))
                } else {
                    Value::Null
                };
                store.apply_live(
                    SyncTable::Buckets,
                    LiveChange::Upsert(with(
                        project("p2"),
                        json!({"archived_at": archived, "updated_at": stamp(clock)}),
                    )),
                );
            }
            6 => {
                let o = match g.next(3) {
                    0 => {
                        Overlay::patch(SyncTable::Tasks, &id, json!({"title": format!("o{step}")}))
                    }
                    1 => Overlay::insert(
                        SyncTable::Tasks,
                        with(
                            row(format!("tmp{step}")),
                            json!({"id": format!("tmp-{id}")}),
                        ),
                    ),
                    _ => Overlay::remove(SyncTable::Tasks, &id),
                };
                writes.push(store.begin(vec![o]));
            }
            7 if !writes.is_empty() => {
                let w = writes.remove(g.next(writes.len() as u64) as usize);
                if g.next(2) == 0 {
                    w.settle(vec![(SyncTable::Tasks, vec![row(format!("a{step}"))])]);
                } else {
                    w.fail();
                }
            }
            8 => store.answer(SyncTable::Tasks, vec![row(format!("ans{step}"))]),
            9 => store.apply_live(
                SyncTable::Comments,
                LiveChange::Upsert(comment(&format!("c{}", g.next(6)), &id, &stamp(clock))),
            ),
            10 => store.apply_live(
                SyncTable::Queue,
                LiveChange::Upsert(queue_row(&format!("q{}", g.next(6)), &id, &stamp(clock))),
            ),
            11 => store.apply_live(
                SyncTable::Relations,
                LiveChange::Upsert(with(
                    relation(&format!("r{}", g.next(6)), &stamp(clock)),
                    json!({"blocker_task_id": id, "blocked_task_id": format!("t{}", g.next(12))}),
                )),
            ),
            12 => store.apply_live(
                SyncTable::Waiting,
                LiveChange::Upsert(waiting_row(&format!("w{}", g.next(6)), &id, &stamp(clock))),
            ),
            13 => {
                let table = [
                    SyncTable::TagLinks,
                    SyncTable::Relations,
                    SyncTable::Waiting,
                    SyncTable::Queue,
                ][g.next(4) as usize];
                let row = ["l", "r", "w", "q"][g.next(4) as usize];
                store.apply_live(table, LiveChange::Delete(format!("{row}{}", g.next(6))));
            }
            _ => store.apply_live(
                SyncTable::TagLinks,
                LiveChange::Upsert(tag_link(&format!("l{}", g.next(6)), &id, &stamp(clock))),
            ),
        }
        let published = store.subscribe().borrow().clone();
        let now = store.snapshot();
        same_lists(&now, &store.snapshot_rebuilt(), step);
        changes_cover(&published, &now, step);
        seen_waiting |= !now.waiting.is_empty();
        seen_children |= now.indexes.children.keys().next().is_some();
        seen_blockers |= now.indexes.blockers.keys().next().is_some();
        // Nothing changed: the same snapshot, the same lists.
        assert!(
            Arc::ptr_eq(&now, &store.snapshot()),
            "step {step}: pulled twice, built once"
        );
    }
    assert!(
        seen_waiting && seen_children && seen_blockers,
        "the run exercised every kind of row"
    );
}

#[test]
fn the_snapshot_assembled_per_id_equals_one_built_from_scratch() {
    for seed in 1..=6 {
        run(seed, timing());
    }
}

#[test]
fn changes_since_the_last_publish_name_every_changed_task() {
    // Nothing is published while the frame waits: each snapshot's changes run from the last one sent.
    let slow = Timing {
        publish_ms: 1_000_000_000,
        bulk_publish_ms: 1_000_000_000,
        ..timing()
    };
    for seed in 7..=12 {
        run(seed, slow);
    }
}
