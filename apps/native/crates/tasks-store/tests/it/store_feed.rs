//! NT-6: the grant feed (4) and search (2) sections of `apps/app/src/lib/sync/store.test.ts`,
//! split from `store.rs` (one to one, unchanged) to keep each file under the 32 KB ratchet.
//!
//! The trap: sharing bumps no stamp, so only the grant feed and the access check show or hide
//! what it changed; and the copy answers search alone only when it holds every task.

use crate::support;

use std::cell::Cell;
use std::rc::Rc;

use moduo_contracts::vocab::AccessChangeResource;
use moduo_sync_kernel::collection::Truncation;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::Store;
use serde_json::json;
use support::*;

const HOUR: i64 = 60 * 60_000;

// ── the grant feed (TV-D11b) ────────────────────────────────────────────────

/// Not the periodic check: only the feed can bring these at once.
fn shared_store(
    server: &Fake,
    copies: &Rc<moduo_tasks_store::device_copy::DeviceCopies>,
) -> Rc<TestStore> {
    new_store(
        server,
        copies,
        moduo_tasks_store::store::Timing {
            access_check_ms: HOUR,
            access_debounce_ms: 0,
            ..timing()
        },
    )
}

#[tokio::test]
async fn a_task_shared_with_you_alone_arrives_at_once_read_by_id_with_its_own_rows() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    let (_dir, copies) = copies();
    let store = shared_store(&server, &copies);
    let hold = store.acquire();
    settled(&store).await;
    store.sync_now().await;
    settled(&store).await;
    // Shared with you: an old task and its comment. No project changed.
    server.edit(SyncTable::Tasks, |rows| {
        rows.push(with(task("shared"), json!({"updated_at": OLD})))
    });
    server.set(SyncTable::Comments, vec![comment("c-1", "shared", OLD)]);
    store.access_changed(change("1", AccessChangeResource::Task, "shared", &at(30)));
    settled(&store).await;
    assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "shared"]);
    assert!(server.read_by_id(SyncTable::Tasks, "shared") > 0);
    // A task new to you brings its comment count through the whole check.
    assert_eq!(store.snapshot().comment_counts.get("shared"), Some(&1));
    hold.release();
}

#[tokio::test]
async fn a_task_moved_into_a_project_you_cant_see_leaves_at_once_with_its_rows() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a"), task("moved")]);
    server.set(
        SyncTable::Completions,
        vec![completion("done-1", "moved", &at(2))],
    );
    let (_dir, copies) = copies();
    let store = shared_store(&server, &copies);
    let hold = store.acquire();
    settled(&store).await;
    // RLS hides it now; Realtime sends nothing for a row you can't see.
    server.set(SyncTable::Tasks, vec![task("a")]);
    server.set(SyncTable::Completions, vec![]);
    store.access_changed(change("2", AccessChangeResource::Task, "moved", &at(30)));
    settled(&store).await;
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
    assert!(store.snapshot().completions.is_empty());
    // And off the device at once.
    store.when_persisted().await;
    assert_eq!(copied_ids(&copies, ME, WS, "tasks").await, ["a"]);
    hold.release();
}

#[tokio::test]
async fn a_project_shared_or_unshared_runs_the_whole_check() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![task("a"), with(task("in-p1"), json!({"bucket_id": "p1"}))],
    );
    let (_dir, copies) = copies();
    let store = shared_store(&server, &copies);
    let hold = store.acquire();
    settled(&store).await;
    let before = server.0.ids_calls.get();
    server.set(SyncTable::Tasks, vec![task("a")]);
    store.access_changed(change("3", AccessChangeResource::Bucket, "p1", &at(30)));
    settled(&store).await;
    assert!(server.0.ids_calls.get() > before);
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
    hold.release();
}

#[tokio::test]
async fn a_change_missed_while_away_is_read_with_the_next_delta_and_handled_once() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    server.feed(change("0", AccessChangeResource::Task, "old", &at(1)));
    let (_dir, copies) = copies();
    let offset = Rc::new(Cell::new(0_i64));
    let clock = offset.clone();
    let store = Rc::new(Store::new(
        server.clone(),
        ME,
        WS,
        moduo_tasks_store::store::StoreOptions {
            clock: Some(Rc::new(move || {
                moduo_sync_kernel::landing::now_ms() + clock.get()
            })),
            ..options(
                &copies,
                moduo_tasks_store::store::Timing {
                    access_check_ms: HOUR,
                    access_debounce_ms: 0,
                    ..timing()
                },
            )
        },
    ));
    let hold = store.acquire();
    settled(&store).await;
    // The session started after "0": the first read only takes the cursor.
    assert_eq!(server.0.access_calls.borrow().first().cloned(), Some(None));
    server.edit(SyncTable::Tasks, |rows| {
        rows.push(with(task("shared"), json!({"updated_at": OLD})))
    });
    server.feed(change("4", AccessChangeResource::Task, "shared", &at(31)));
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "shared"]);
    let once = server.read_by_id(SyncTable::Tasks, "shared");
    // The next delta re-reads the feed's lookback window: "4" isn't handled again, nor later,
    // however long the feed stays quiet (its cursor doesn't move).
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(server.read_by_id(SyncTable::Tasks, "shared"), once);
    offset.set(HOUR);
    store.sync_now().await;
    settled(&store).await;
    offset.set(0);
    assert_eq!(server.read_by_id(SyncTable::Tasks, "shared"), once);
    assert!(!server.reads().iter().any(|r| r
        .ids
        .as_ref()
        .is_some_and(|ids| ids.iter().any(|i| i == "old"))));
    hold.release();
}

// ── search (TV-D11b) ────────────────────────────────────────────────────────

#[tokio::test]
async fn while_the_closed_tasks_are_still_loading_the_server_finds_them_and_the_store_reads_them_in(
) {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![
            with(task("open-quokka"), json!({"title": "quokka open"})),
            with(
                task("done-quokka"),
                json!({"title": "quokka done", "status": "done", "status_category": "done"}),
            ),
        ],
    );
    let release = server.hold_rest();
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    let mid_load = async {
        store.when_loaded().await;
        // Mid-load: the open tasks are in, the closed ones aren't yet.
        assert!(!store.snapshot().rest_loaded);
        assert!(!store.covers_search());
        let ids = store.search_tasks("quokka").await;
        assert_eq!(
            ids.map(sorted),
            Some(vec!["done-quokka".into(), "open-quokka".into()])
        );
        assert!(server.read_by_id(SyncTable::Tasks, "done-quokka") > 0);
        assert!(store.snapshot().tasks.iter().any(|t| t.id == "done-quokka"));
        release.send(()).unwrap();
    };
    tokio::join!(store.run(), mid_load);
    settled(&store).await;
    // Once the copy holds everything, it answers alone: no server search.
    let calls = server.0.search_calls.get();
    assert!(store.covers_search());
    assert_eq!(store.search_tasks("quokka").await, None);
    assert_eq!(server.0.search_calls.get(), calls);
}

#[tokio::test]
async fn a_copy_cut_at_its_ceiling_asks_the_server_and_reads_only_the_matches_it_lacks() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("held"), json!({"title": "plan held"}))],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    // A task past the read's ceiling: the copy never got it.
    server.edit(SyncTable::Tasks, |rows| {
        rows.push(with(task("beyond"), json!({"title": "plan beyond"})))
    });
    store.set_truncated(
        SyncTable::Tasks,
        Some(Truncation {
            scope: "tasks".into(),
            shown: 1,
            total: None,
        }),
    );
    server.clear_reads();
    let ids = store.search_tasks("plan").await;
    assert_eq!(ids.map(sorted), Some(vec!["beyond".into(), "held".into()]));
    let asked: Vec<Option<Vec<String>>> = server.reads().into_iter().map(|r| r.ids).collect();
    assert_eq!(asked, vec![Some(vec!["beyond".to_string()])]);
    assert_eq!(sorted(task_ids(&store.snapshot())), ["beyond", "held"]);
}
