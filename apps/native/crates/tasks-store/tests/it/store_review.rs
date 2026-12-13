//! NT-6 review: the copy goes in once and every read waits for it, "not in the list" is not
//! "gone" until the rest is read, the 24 h whole read, `sync_now` waits for its follow-up, and
//! `when_loaded` lets go on dispose.

use crate::support;

use std::cell::Cell;
use std::rc::Rc;

use moduo_sync_kernel::registry::{DisposeOpts, RegisteredStore};
use moduo_tasks_store::reads::{Part, SyncTable};
use moduo_tasks_store::store::{Clock, Store};
use serde_json::json;
use support::*;

const DAY: i64 = 24 * 60 * 60_000;

fn keep() -> DisposeOpts {
    DisposeOpts {
        persist: true,
        erase: false,
    }
}

async fn ticks() {
    for _ in 0..5 {
        tokio::task::yield_now().await;
    }
}

fn done(id: &str) -> serde_json::Value {
    with(
        task(id),
        json!({"status": "done", "status_category": "done"}),
    )
}

/// A copy holding `rows`, written by a store that is gone.
async fn seed_copy(
    server: &Fake,
    copies: &Rc<moduo_tasks_store::device_copy::DeviceCopies>,
    rows: Vec<serde_json::Value>,
) {
    server.set(SyncTable::Tasks, rows);
    let (first, hold) = make_store(server, copies);
    persisted(&first).await;
    hold.release();
    first.dispose(keep());
    first.when_persisted().await;
    server.clear_reads();
}

#[tokio::test]
async fn a_read_racing_hydrate_waits_for_the_copy() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    seed_copy(&server, &copies, vec![task("a"), task("hidden")]).await;
    // Deleted on the server since: a delta from the copy's cursor drops it.
    server.set(
        SyncTable::Tasks,
        vec![
            task("a"),
            with(
                task("hidden"),
                json!({"deleted_at": at(30), "updated_at": at(30)}),
            ),
        ],
    );
    let store = new_store(&server, &copies, timing());
    let _hold = store.acquire();
    futures::join!(store.hydrate(), store.sync_now());
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
    assert!(!store.snapshot().from_cache);
}

#[tokio::test]
async fn a_read_racing_run_waits_for_the_copy() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    seed_copy(&server, &copies, vec![task("a"), task("hidden")]).await;
    server.set(SyncTable::Tasks, vec![task("a")]);
    let store = new_store(&server, &copies, timing());
    let _hold = store.acquire();
    futures::join!(store.run(), store.sync_now());
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
    assert!(!store.snapshot().from_cache);
}

#[tokio::test]
async fn a_done_task_in_the_copy_stays_until_the_rest_lands_without_it() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    seed_copy(&server, &copies, vec![task("a"), done("d")]).await;
    server.set(SyncTable::Tasks, vec![task("a")]);
    // Every read is whole: the first-load path, with a copy on the device.
    let t = moduo_tasks_store::store::Timing {
        full_read_ms: 0,
        ..timing()
    };
    let store = new_store(&server, &copies, t);
    let _hold = store.acquire();
    let gate = server.hold_rest();
    let check = async {
        store.when_loaded().await;
        // Open tasks are in, the rest is held back: d isn't gone yet.
        for _ in 0..50 {
            if server.reads().iter().any(|r| r.part == Some(Part::Open)) {
                break;
            }
            tokio::task::yield_now().await;
        }
        ticks().await;
        assert!(
            !store.snapshot().rest_loaded || task_ids(&store.snapshot()).contains(&"d".to_string())
        );
        assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "d"]);
        gate.send(()).unwrap();
    };
    futures::join!(store.run(), check);
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
}

#[tokio::test]
async fn a_copy_read_whole_over_a_day_ago_is_read_whole_again() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let now = Rc::new(Cell::new(1_000_000_000_000_i64));
    let clock: Clock = {
        let now = now.clone();
        Rc::new(move || now.get())
    };
    let opts = || {
        let mut o = options(&copies, timing());
        o.clock = Some(clock.clone());
        o
    };
    server.set(SyncTable::Tasks, vec![task("a")]);
    let first = Rc::new(Store::new(server.clone(), ME, WS, opts()));
    let hold = first.acquire();
    persisted(&first).await;
    hold.release();
    first.dispose(keep());
    first.when_persisted().await;

    // An hour on: a delta.
    now.set(now.get() + 60 * 60_000);
    server.clear_reads();
    let soon = Rc::new(Store::new(server.clone(), ME, WS, opts()));
    let hold = soon.acquire();
    settled(&soon).await;
    assert!(!server.reads().iter().any(|r| r.part == Some(Part::Open)));
    hold.release();
    soon.dispose(DisposeOpts {
        persist: false,
        erase: false,
    });

    // A day after the whole read: whole again.
    now.set(now.get() + DAY);
    server.clear_reads();
    let later = Rc::new(Store::new(server.clone(), ME, WS, opts()));
    let _hold = later.acquire();
    settled(&later).await;
    assert!(server
        .reads()
        .iter()
        .any(|r| r.table == SyncTable::Tasks && r.part == Some(Part::Open)));
}

#[tokio::test]
async fn sync_now_during_a_read_resolves_after_the_follow_up_read() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let held = server.hold_read(SyncTable::Areas);
    let second = async {
        ticks().await;
        server.edit(SyncTable::Tasks, |rows| {
            rows.push(with(task("b"), json!({"updated_at": at(20)})))
        });
        let wait = store.sync_now();
        let release = async {
            ticks().await;
            held.send(vec![]).unwrap();
        };
        futures::join!(wait, release);
        // The follow-up read ran before sync_now resolved: b is in.
        assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "b"]);
    };
    futures::join!(store.sync_now(), second);
}

#[tokio::test]
async fn when_loaded_lets_go_when_the_store_is_disposed_first() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let store = new_store(&server, &copies, timing());
    let dispose = async {
        ticks().await;
        store.dispose(keep());
    };
    let done = tokio::time::timeout(std::time::Duration::from_secs(2), async {
        futures::join!(store.when_loaded(), dispose);
    })
    .await;
    assert!(done.is_ok(), "when_loaded hung after dispose");
}
