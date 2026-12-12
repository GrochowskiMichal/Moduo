//! Scenarios through the store: one title edit end to end, a Realtime burst, and a cold load
//! from the device copy.

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use moduo_tasks_core::change::TaskChange;
use moduo_tasks_store::device_copy::DeviceCopies;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, Snapshot};
use moduo_tasks_ui::TasksHost as _;
use serde_json::{json, Map};

use crate::fixture::{task_id, Fixture};
use crate::harness::{
    feed, first_row, frame, loaded, mount, pick, row_drawn, store, view_runs, Exec, Loaded, Rt, DT,
};
use crate::stats::{ms, time, Row, Samples};
use crate::Plan;

const BURST: usize = 50;

fn title_shown(rt: &mut Rt, id: &str) -> Option<String> {
    rt.state
        .tasks()
        .ctx
        .snapshot
        .tasks
        .iter()
        .find(|t| t.id == id)
        .map(|t| t.title.clone())
}

/// 2. One title edit: the command through the store (its overlay, the server's answer, the
///    snapshot published), the window taking the snapshot, and the next frame.
pub fn edit(exec: &Exec, l: &Loaded, rt: &mut Rt, size: usize, plan: &Plan) -> Row {
    let id = first_row(rt);
    let (mut store_ms, mut ui_ms, mut frame_ms, mut total) = (
        Samples::default(),
        Samples::default(),
        Samples::default(),
        Samples::default(),
    );
    let mut last = String::new();
    let since = std::time::Instant::now();
    let mut run = 0;
    while plan.more(run, since) {
        last = format!("Perf edit {run}");
        let change = TaskChange {
            title: Some(last.clone()),
            ..TaskChange::default()
        };
        let ((), s) = time(|| exec.run(l.cmds.patch_task(&id, &change)));
        let snap = l.store.snapshot();
        let u = feed(rt, snap);
        let f = frame(rt);
        if run >= plan.warm {
            store_ms.push(s);
            ui_ms.push(u);
            frame_ms.push(f);
            total.push(s + u + f);
        }
        run += 1;
    }
    assert_eq!(l.said.errors.get(), 0, "no edit was refused");
    assert_eq!(
        title_shown(rt, &id).as_deref(),
        Some(last.as_str()),
        "the edit shows"
    );
    Row::new(size, "edit_title")
        .timing("store_ms", store_ms)
        .timing("ui_ms", ui_ms)
        .timing("frame_ms", frame_ms)
        .timing("total_ms", total)
}

/// 3. 50 Realtime upserts as fast as they come. The store applies them back to back (its own
///    thread in the app); the window, at 120 Hz, takes the newest snapshot whenever it is free
///    (a two-thread timeline, replayed here on one thread). `total_ms`: the first upsert to the
///    last one on screen.
pub fn burst(l: &Loaded, rt: &mut Rt, size: usize, fixture: &Fixture, plan: &Plan) -> Row {
    let (mut store_ms, mut ui_ms, mut total) =
        (Samples::default(), Samples::default(), Samples::default());
    let (mut snapshots, mut takes, mut runs) = (0usize, 0usize, 0u64);
    let frame_ms = DT * 1000.0;
    let since = std::time::Instant::now();
    let mut run = 0;
    while plan.more(run, since) {
        // The store's side: each publish's time and snapshot (what the window is sent: the store
        // coalesces changes to a frame, and its timer sends the last one when the frame is due).
        let mut published: Vec<(f64, Arc<Snapshot>)> = Vec::new();
        let (mut clock, mut work) = (0.0, 0.0);
        let mut sent = l.store.subscribe();
        sent.mark_unchanged();
        for k in 0..BURST {
            let id = task_id((k * fixture.tasks / BURST + run * 7) % fixture.tasks);
            let mut cols = Map::new();
            cols.insert("title".into(), json!(format!("Live {run}.{k}")));
            let row = l.server.write_task(&id, cols).expect("a fixture task");
            let ((), s) = time(|| {
                l.store
                    .apply_live(SyncTable::Tasks, LiveChange::Upsert(row))
            });
            clock += s;
            work += s;
            if sent.has_changed().unwrap_or(false) {
                published.push((clock, sent.borrow_and_update().clone()));
            }
        }
        if let Some(due) = l.store.publish_due_at() {
            // The frame's timer: the rest goes when it is due, never before the burst's end.
            let wait = (due - moduo_sync_kernel::landing::now_ms()).max(0) as f64;
            let ((), s) = time(|| l.store.publish_pending());
            work += s;
            clock += wait + s;
            if sent.has_changed().unwrap_or(false) {
                published.push((clock, sent.borrow_and_update().clone()));
            }
        }
        // The store's work (the upserts and the frame's publish), apart from the wait for it.
        let store_total = work;
        // The window's side: free at `ui`, it wakes on the next frame after a publish.
        let (mut ui, mut shown, mut ui_work, mut n) = (0.0f64, 0usize, 0.0, 0usize);
        let before = view_runs(rt);
        while shown < published.len() {
            let next = published[shown].0.max(ui);
            let at = (next / frame_ms).ceil() * frame_ms;
            let newest = published
                .iter()
                .rposition(|(t, _)| *t <= at)
                .unwrap_or(shown);
            let d = feed(rt, published[newest].1.clone()) + frame(rt);
            ui = at + d;
            ui_work += d;
            n += 1;
            shown = newest + 1;
        }
        if run >= plan.warm {
            store_ms.push(store_total);
            ui_ms.push(ui_work);
            total.push(ui);
            snapshots = published.len();
            takes = n;
            runs = view_runs(rt) - before;
        }
        run += 1;
    }
    Row::new(size, "burst_50")
        .timing("store_ms", store_ms)
        .timing("ui_ms", ui_ms)
        .timing("total_ms", total)
        .count("snapshots", snapshots as f64)
        .count("ui_rebuilds", takes as f64)
        .count("view_runs", runs as f64)
}

/// A device copy of the fixture, written by a store that loaded it from the server.
pub struct Copy {
    dir: PathBuf,
    pub copies: Rc<DeviceCopies>,
}

impl Drop for Copy {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

pub fn device_copy(exec: &Exec, fixture: &Fixture) -> Copy {
    let dir = std::env::temp_dir().join(format!(
        "moduo-perf-{}-{}",
        std::process::id(),
        fixture.tasks
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a temp folder");
    let copies = Rc::new(DeviceCopies::open(dir.clone()));
    let l = loaded(exec, fixture, Some(copies.clone()));
    l.store.persist_now();
    exec.run(l.store.when_persisted());
    drop(l);
    Copy { dir, copies }
}

/// 6. Cold load: a new store reads the device copy (its first snapshot), the window (mounted,
///    empty, on All) takes it, and frames run until the List's first row is drawn.
pub fn cold(exec: &Exec, copy: &Copy, fixture: &Fixture, size: usize, plan: &Plan) -> Row {
    let (mut copy_ms, mut ui_ms, mut frames_ms, mut total) = (
        Samples::default(),
        Samples::default(),
        Samples::default(),
        Samples::default(),
    );
    let mut frames_n = 0;
    let since = std::time::Instant::now();
    let mut run = 0;
    while plan.more(run, since) {
        let mut rt = mount();
        rt.update(|s, _| s.tasks().act(|t| t.pick("all")));
        rt.frame(DT);
        let t = std::time::Instant::now();
        let l = store(
            &crate::server::PerfServer::new(fixture),
            Some(copy.copies.clone()),
        );
        exec.run(l.store.hydrate());
        let snap = l.store.snapshot();
        let c = ms(t);
        assert!(
            snap.from_cache && snap.tasks.len() == fixture.tasks,
            "the copy shows every task"
        );
        let u = feed(&mut rt, snap);
        if rt.state.tasks().place() != "all" {
            pick(&mut rt, "all");
        }
        let first = first_row(&mut rt);
        let (mut f, mut n) = (0.0, 0);
        while !row_drawn(&rt, &first) {
            assert!(n < 30, "the first row is drawn within 30 frames");
            f += frame(&mut rt);
            n += 1;
        }
        let all = ms(t);
        if run >= plan.warm {
            copy_ms.push(c);
            ui_ms.push(u);
            frames_ms.push(f);
            total.push(all);
            frames_n = n;
        }
        run += 1;
    }
    Row::new(size, "cold_load")
        .timing("copy_ms", copy_ms)
        .timing("ui_ms", ui_ms)
        .timing("frames_ms", frames_ms)
        .timing("total_ms", total)
        .count("frames", frames_n as f64)
}
