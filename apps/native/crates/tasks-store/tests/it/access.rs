//! NT-6: the access check and the grant feed, the brief's own cases (specs/native-tasks.md,
//! AC4), against \`support/mod.rs\` (the kit from \`apps/app/src/lib/sync/store.fake.spec.ts\`).
//! The TS behaviour they hold is \`store.ts\` \`checkAccess\`, \`noteAccessChanges\` and
//! \`recheckTasks\`.
//!
//! The trap: RLS hides a row you lose access to, so no delta ever reports it; only comparing
//! the server's live ids with the copy drops it. An id list cut at its ceiling can't tell
//! "gone" from "not reached", so it drops nothing.

use crate::support;

use moduo_contracts::vocab::AccessChangeResource;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::Timing;
use support::*;

fn quiet() -> Timing {
    Timing {
        access_check_ms: 60 * 60_000,
        access_debounce_ms: 0,
        ..timing()
    }
}

#[tokio::test]
async fn ids_no_longer_returned_are_dropped() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a"), task("b"), task("c")]);
    server.set(
        SyncTable::Comments,
        vec![comment("c-a", "a", &at(2)), comment("c-b", "b", &at(2))],
    );
    let (_dir, copies) = copies();
    let store = new_store(&server, &copies, quiet());
    let hold = store.acquire();
    settled(&store).await;
    assert_eq!(store.snapshot().comment_counts.get("b"), Some(&1));

    // A cut id list drops nothing: absent may only mean not reached.
    server.set(SyncTable::Tasks, vec![task("a")]);
    server.0.ids_incomplete.set(true);
    store.check_access().await;
    assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "b", "c"]);

    // A whole one drops what it lacks, and a task takes its own rows with it.
    server.0.ids_incomplete.set(false);
    store.check_access().await;
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
    assert_eq!(store.snapshot().comment_counts.get("b"), None);
    assert_eq!(store.snapshot().comment_counts.get("a"), Some(&1));
    // Off the device at once.
    store.when_persisted().await;
    assert_eq!(copied_ids(&copies, ME, WS, "tasks").await, ["a"]);
    hold.release();
}

#[tokio::test]
async fn a_grant_feed_change_triggers_the_right_check() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    let (_dir, copies) = copies();
    let store = new_store(&server, &copies, quiet());
    let hold = store.acquire();
    settled(&store).await;

    // A task's grant: that task is read by id, and no id list is read (it was already known).
    server.edit(SyncTable::Tasks, |rows| {
        rows[0] = with(rows[0].clone(), serde_json::json!({"title": "renamed"}))
    });
    let ids_before = server.0.ids_calls.get();
    store.access_changed(change("1", AccessChangeResource::Task, "a", &at(30)));
    settled(&store).await;
    assert!(server.read_by_id(SyncTable::Tasks, "a") > 0);
    assert_eq!(server.0.ids_calls.get(), ids_before);

    // The same change again (a feed read re-reads its lookback) is handled once.
    let reads = server.read_by_id(SyncTable::Tasks, "a");
    store.access_changed(change("1", AccessChangeResource::Task, "a", &at(30)));
    settled(&store).await;
    assert_eq!(server.read_by_id(SyncTable::Tasks, "a"), reads);

    // A project's grant, or a type this build doesn't know (read as the workspace): the whole
    // check, every table's ids.
    for (id, kind) in [
        ("2", AccessChangeResource::Bucket),
        ("3", AccessChangeResource::Workspace),
    ] {
        let before = server.0.ids_calls.get();
        store.access_changed(change(id, kind, "p1", &at(31)));
        settled(&store).await;
        assert!(server.0.ids_calls.get() >= before + SyncTable::ALL.len() - 5);
    }
    hold.release();
}
