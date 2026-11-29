//! NT-6: the Tasks store's reads, ported one to one from \`apps/app/src/lib/sync/store.test.ts\`
//! (with its kit \`store.fake.spec.ts\`, here \`support/mod.rs\`): the sections delta (4), echo (1),
//! TS-3a (2), a delete stays (3), the copy is one person's (7), no-stamp sharing (3), honest copy
//! (4), tombstones (3), the grant feed (4), search (2) and archived (1).
//!
//! Not ported, or ported in part (each needs writes, NT-8, or is React-only):
//!   - echo: "your own pending write is skipped on echo" — \`begin\`/\`settle\` are writes (NT-8).
//!   - TS-3a "shows what the collection holds": its overlay step (\`begin\`, \`fail\`) is NT-8, and
//!     the TanStack collection's \`status\` is React-only; the rest is ported.
//!   - TS-3a "dispose cleans the collections up": the late TanStack subscriber is React-only.
//!   - a delete stays: "a read that started before a delete answer" (\`begin\`, \`settle\`) and "a
//!     task leaving my queue" (\`queueOp\`) are writes (NT-8).
//!   - the copy is one person's: "sign-out keeps what waits" is ported up to the person signing
//!     back in; sending the capture is the outbox (NT-8). "account deletion" and "a session that
//!     merely failed to load" seed what waits straight into the copy instead of \`enqueue\`.
//!   - honest copy: "opening Tasks makes your Inbox" (\`seedInbox\`, a write), "two tabs never drop
//!     each other's waiting captures" (the outbox) and "every surface's queue ops share one chain"
//!     (\`queueOp\`) are NT-8.
//!   - archived: the overlay step (\`begin\` an archive, \`fail\`) is NT-8; \`answer\` lands rows.
//!
//! The trap: rows you lose access to never appear in a delta, and "not in the list" is not
//! "gone" until the rest of the tasks has been read.

mod support;

use std::cell::Cell;
use std::rc::Rc;

use moduo_contracts::vocab::AccessChangeResource;
use moduo_sync_kernel::collection::Truncation;
use moduo_sync_kernel::registry::{DisposeOpts, RegisteredStore};
use moduo_sync_kernel::stamps::stamp_minus;
use moduo_tasks_store::reads::{Part, SyncTable};
use moduo_tasks_store::store::{LiveChange, Store};
use serde_json::json;
use support::*;

const LAG: i64 = 5 * 60_000;
const HOUR: i64 = 60 * 60_000;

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

// ── delta sync (AC12.2) ─────────────────────────────────────────────────────

#[tokio::test]
async fn a_first_load_reads_open_tasks_shows_them_then_the_rest() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![
            task("open"),
            with(
                task("done"),
                json!({"status": "done", "status_category": "done"}),
            ),
        ],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let parts: Vec<Option<Part>> = server
        .reads()
        .iter()
        .filter(|r| r.table == SyncTable::Tasks)
        .map(|r| r.part)
        .collect();
    assert_eq!(parts, vec![Some(Part::Open), Some(Part::Rest)]);
    assert_eq!(sorted(task_ids(&store.snapshot())), ["done", "open"]);
    assert!(store.snapshot().rest_loaded);
}

#[tokio::test]
async fn opens_from_the_device_copy_then_fetches_only_rows_changed_since_its_cursor() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a"), task("b")]);
    let (_dir, copies) = copies();
    let (first, hold) = make_store(&server, &copies);
    persisted(&first).await;
    hold.release();
    first.dispose(keep());
    first.when_persisted().await;
    assert_eq!(copy_keys(&copies).await, [format!("{ME}:{WS}")]);

    // Meanwhile on the server: b renamed, c added, a deleted.
    server.edit(SyncTable::Tasks, |rows| {
        rows[1] = with(
            rows[1].clone(),
            json!({"title": "b renamed", "updated_at": at(10)}),
        );
        rows.push(with(task("c"), json!({"updated_at": at(11)})));
        rows[0] = with(
            rows[0].clone(),
            json!({"deleted_at": at(12), "updated_at": at(12)}),
        );
    });
    server.clear_reads();

    let store = new_store(&server, &copies, timing());
    let hold = store.acquire();
    // Before the server answers, the copy is on screen.
    store.hydrate().await;
    assert!(store.snapshot().from_cache);
    assert_eq!(title_of(&store, "b").as_deref(), Some("b"));
    settled(&store).await;

    let read = server
        .reads()
        .into_iter()
        .find(|r| r.table == SyncTable::Tasks)
        .unwrap();
    // Only what changed since the cursor (a few minutes early, for late commits).
    assert_eq!(read.since, Some(stamp_minus(&at(1), LAG)));
    assert_eq!(read.part, None);
    let snap = store.snapshot();
    assert!(!snap.from_cache);
    assert_eq!(sorted(task_ids(&snap)), ["b", "c"]);
    assert_eq!(title_of(&store, "b").as_deref(), Some("b renamed"));
    hold.release();
}

#[tokio::test]
async fn opening_from_the_device_copy_the_first_delta_drops_rows_whose_access_was_taken_away() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a"), task("hidden")]);
    let (_dir, copies) = copies();
    let (first, hold) = make_store(&server, &copies);
    persisted(&first).await;
    hold.release();
    first.dispose(keep());
    first.when_persisted().await;
    // Meanwhile the project went private: the row is gone from every read, never "deleted",
    // so no delta reports it.
    server.set(SyncTable::Tasks, vec![task("a")]);
    let store = new_store(&server, &copies, timing());
    let hold = store.acquire();
    settled(&store).await;
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
    hold.release();
}

#[tokio::test]
async fn a_live_change_lands_only_when_the_server_stamped_it_later() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    store.apply_live(
        SyncTable::Tasks,
        LiveChange::Upsert(with(
            task("a"),
            json!({"title": "older", "updated_at": at(4)}),
        )),
    );
    assert_eq!(title_of(&store, "a").as_deref(), Some("a"));
    store.apply_live(
        SyncTable::Tasks,
        LiveChange::Upsert(with(
            task("a"),
            json!({"title": "newer", "updated_at": at(6)}),
        )),
    );
    assert_eq!(title_of(&store, "a").as_deref(), Some("newer"));
}

// ── TS-3a: the snapshot comes from the collections ──────────────────────────

#[tokio::test]
async fn shows_what_the_collection_holds_and_keeps_arrays_while_nothing_changed() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(
            task("a"),
            json!({"title": "Server", "updated_at": at(5)}),
        )],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    assert_eq!(store.collection_has(SyncTable::Tasks, "a"), Some(true));
    let first = store.snapshot();
    assert_eq!(task_ids(&first), ["a"]);

    // A live row lands in the collection and the snapshot together.
    store.apply_live(
        SyncTable::Tasks,
        LiveChange::Upsert(with(task("b"), json!({"updated_at": at(6)}))),
    );
    assert_eq!(store.collection_has(SyncTable::Tasks, "b"), Some(true));
    let second = store.snapshot();
    assert_eq!(task_ids(&second), ["a", "b"]);
    // Tables nothing touched keep their arrays (no redraw).
    assert!(std::sync::Arc::ptr_eq(&second.buckets, &first.buckets));
    assert!(std::sync::Arc::ptr_eq(
        &second.completions,
        &first.completions
    ));

    // A delete leaves both.
    store.apply_live(SyncTable::Tasks, LiveChange::Delete("b".into()));
    assert_eq!(store.collection_has(SyncTable::Tasks, "b"), Some(false));
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
}

#[tokio::test]
async fn dispose_cleans_the_collections_up_and_makes_none_again() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    store.dispose(DisposeOpts {
        persist: false,
        erase: false,
    });
    assert_eq!(store.collection_has(SyncTable::Tasks, "a"), None);
    assert!(store.snapshot().tasks.is_empty());
}

// ── a delete stays deleted ──────────────────────────────────────────────────

#[tokio::test]
async fn nor_before_a_teammates_delete_arriving_live() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let release = server.hold_read(SyncTable::Tasks);
    let teammate = async {
        ticks().await;
        store.apply_live(
            SyncTable::Tasks,
            LiveChange::Upsert(with(
                task("a"),
                json!({"deleted_at": at(20), "updated_at": at(20)}),
            )),
        );
        release
            .send(vec![with(task("a"), json!({"updated_at": at(5)}))])
            .unwrap();
    };
    tokio::join!(store.sync_now(), teammate);
    settled(&store).await;
    assert!(store.snapshot().tasks.is_empty());
    // A later restore (a newer stamp) still comes back.
    store.apply_live(
        SyncTable::Tasks,
        LiveChange::Upsert(with(task("a"), json!({"updated_at": at(25)}))),
    );
    assert_eq!(task_ids(&store.snapshot()), ["a"]);
}

// ── the device copy is one person's ─────────────────────────────────────────

#[tokio::test]
async fn sign_out_wipes_every_copy_and_stops_the_stores() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("private-plan")]);
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    let store = people.store(ME, WS);
    let hold = store.acquire();
    persisted(&store).await;
    assert_eq!(copy_keys(&copies).await.len(), 1);

    // What a sign-out and account deletion call.
    people.lifecycle.wipe(true).await.unwrap();
    assert!(copy_keys(&copies).await.is_empty());
    // Nothing is written back after sign-out.
    store.persist_now();
    store.when_persisted().await;
    assert!(copy_keys(&copies).await.is_empty());
    hold.release();
}

#[tokio::test]
async fn sign_out_keeps_what_waits_to_sync_rows_go() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("private-plan")]);
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    let store = people.store(ME, WS);
    let hold = store.acquire();
    persisted(&store).await;
    // Captured offline (the outbox is NT-8: written straight into the copy here).
    seed_waiting(&copies, ME, WS, "op-1").await;

    people.lifecycle.wipe(true).await.unwrap();
    let copy = copies.read(ME, WS).await.unwrap().unwrap();
    assert_eq!(copy.outbox.len(), 1);
    assert!(copy.tables.values().all(|t| t.rows.is_empty())); // no rows stay
    hold.release();

    // Someone else signs in on this device: the first person's capture stays.
    people
        .lifecycle
        .attach_user(Some("user-other"))
        .await
        .unwrap();
    let copy = copies.read(ME, WS).await.unwrap().unwrap();
    assert_eq!(copy.outbox.len(), 1);
}

#[tokio::test]
async fn account_deletion_wipes_what_waits_too() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    let store = people.store(ME, WS);
    let hold = store.acquire();
    persisted(&store).await;
    seed_waiting(&copies, ME, WS, "op-1").await;
    people.lifecycle.wipe(false).await.unwrap();
    assert!(copy_keys(&copies).await.is_empty());
    hold.release();
}

#[tokio::test]
async fn a_session_that_merely_failed_to_load_keeps_the_copy_and_what_waits() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    let store = people.store(ME, WS);
    let hold = store.acquire();
    persisted(&store).await;
    seed_waiting(&copies, ME, WS, "op-1").await;
    hold.release();

    people.lifecycle.attach_user(None).await.unwrap();
    store.when_persisted().await;
    let copy = copies.read(ME, WS).await.unwrap().unwrap();
    assert_eq!(copy.outbox.len(), 1);
    assert_eq!(copied_ids(&copies, ME, WS, "tasks").await, ["a"]);
}

#[tokio::test]
async fn copies_of_workspaces_no_longer_on_your_list_go() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    for ws in ["ws-kept", "ws-left"] {
        let store = people.store(ME, ws);
        let hold = store.acquire();
        persisted(&store).await;
        hold.release();
    }
    people
        .lifecycle
        .keep_workspaces(ME, &["ws-kept"])
        .await
        .unwrap();
    assert_eq!(copy_keys(&copies).await, [format!("{ME}:ws-kept")]);
}

#[tokio::test]
async fn another_person_never_sees_the_first_ones_copy() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a-secret"), json!({"title": "A's private task"}))],
    );
    let (_dir, copies) = copies();
    let people = People::new(&server, &copies);
    let a = people.store("user-a", WS);
    let hold_a = a.acquire();
    persisted(&a).await;
    hold_a.release();
    assert!(copy_keys(&copies).await.contains(&format!("user-a:{WS}")));

    // B signs in on the same device: A's copy goes; B's store starts empty.
    people.lifecycle.attach_user(Some("user-b")).await.unwrap();
    assert!(!copy_keys(&copies)
        .await
        .iter()
        .any(|k| k.starts_with("user-a:")));
    server.set(SyncTable::Tasks, vec![]);
    let b = people.store("user-b", WS);
    assert!(!Rc::ptr_eq(&a, &b));
    let mut seen: Vec<String> = Vec::new();
    let hold_b = b.acquire();
    b.hydrate().await;
    seen.extend(b.snapshot().tasks.iter().map(|t| t.title.clone()));
    settled(&b).await;
    seen.extend(b.snapshot().tasks.iter().map(|t| t.title.clone()));
    assert!(!seen.contains(&"A's private task".to_string()));
    assert!(b.snapshot().tasks.is_empty());
    hold_b.release();
}

#[tokio::test]
async fn a_projects_tasks_leave_the_device_once_access_to_it_is_taken_away() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![
            with(task("mine"), json!({"bucket_id": "inbox"})),
            with(task("in-private-1"), json!({"bucket_id": "p1"})),
            with(task("in-private-2"), json!({"bucket_id": "p1"})),
        ],
    );
    let (_dir, copies) = copies();
    let store = new_store(
        &server,
        &copies,
        moduo_tasks_store::store::Timing {
            access_check_ms: 0,
            ..timing()
        },
    );
    let hold = store.acquire();
    persisted(&store).await;

    // The project was made private: RLS hides its tasks. No delete reaches the device, and a
    // delta never returns them.
    server.edit(SyncTable::Tasks, |rows| {
        rows.retain(|t| t["bucket_id"] != "p1");
    });
    store.sync_now().await;
    settled(&store).await;
    store.when_persisted().await;

    assert_eq!(task_ids(&store.snapshot()), ["mine"]);
    assert_eq!(copied_ids(&copies, ME, WS, "tasks").await, ["mine"]);
    hold.release();
}

// ── what changes without a stamp (sharing, TV-D10) ──────────────────────────

#[tokio::test]
async fn a_task_shared_with_you_since_arrives_at_the_access_check_read_by_id() {
    let server = Fake::new();
    server.set(
        SyncTable::Tasks,
        vec![with(task("a"), json!({"updated_at": at(5)}))],
    );
    let (_dir, copies) = copies();
    let store = new_store(
        &server,
        &copies,
        moduo_tasks_store::store::Timing {
            access_check_ms: 0,
            ..timing()
        },
    );
    let hold = store.acquire();
    settled(&store).await;
    // A project was shared with you: its old task (an old stamp) is visible now.
    server.edit(SyncTable::Tasks, |rows| {
        rows.push(with(task("shared"), json!({"updated_at": OLD})))
    });
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(sorted(task_ids(&store.snapshot())), ["a", "shared"]);
    assert!(server.read_by_id(SyncTable::Tasks, "shared") > 0);
    hold.release();
}

#[tokio::test]
async fn a_project_shared_with_you_brings_its_statuses_at_once() {
    let server = Fake::new();
    let mate = |id: &str| with(project(id), json!({"owner_id": "u-mate"}));
    server.set(SyncTable::Buckets, vec![mate("mine")]);
    let (_dir, copies) = copies();
    // Not the periodic check: only the projects changing can run it.
    let store = new_store(
        &server,
        &copies,
        moduo_tasks_store::store::Timing {
            access_check_ms: HOUR,
            ..timing()
        },
    );
    let hold = store.acquire();
    settled(&store).await;
    // A first delta, so the store is past its first load.
    store.sync_now().await;
    settled(&store).await;
    server.set(SyncTable::Buckets, vec![mate("mine"), mate("shared")]);
    server.set(
        SyncTable::Statuses,
        vec![status_row("st-shared", "shared", OLD)],
    );
    store.sync_now().await;
    settled(&store).await;
    let ids: Vec<String> = store
        .snapshot()
        .statuses
        .iter()
        .map(|s| s.id.clone())
        .collect();
    assert_eq!(ids, ["st-shared"]);
    hold.release();
}

#[tokio::test]
async fn projects_and_areas_are_read_whole_each_time() {
    let server = Fake::new();
    server.set(SyncTable::Areas, vec![area("work")]);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let areas = |store: &TestStore| -> Vec<String> {
        store
            .snapshot()
            .areas
            .iter()
            .map(|a| a.id.clone())
            .collect()
    };
    assert_eq!(areas(&store), ["work"]);
    // A project in "home" was shared with you; "work"'s only project wasn't any more.
    server.set(SyncTable::Areas, vec![area("home")]);
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(areas(&store), ["home"]);
    assert!(server
        .reads()
        .iter()
        .filter(|r| r.table == SyncTable::Areas)
        .all(|r| r.since.is_none()));
}

// ── staying honest about the copy ───────────────────────────────────────────

#[tokio::test]
async fn a_later_read_the_server_refuses_says_the_copy_isnt_up_to_date_and_keeps_it() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    server.refuse_reads(Some("JWT expired"));
    store.sync_now().await;
    settled(&store).await;
    let snap = store.snapshot();
    assert_eq!(snap.error, None);
    assert_eq!(snap.sync_error.as_deref(), Some("JWT expired"));
    assert_eq!(task_ids(&snap), ["a"]);
    server.refuse_reads(None);
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(store.snapshot().sync_error, None);
}

// ── tombstones: hard deletes delta too (TV-D11b) ────────────────────────────

#[tokio::test]
async fn the_queue_and_tag_links_read_only_what_changed_and_a_hard_delete_leaves_the_copy() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a"), task("b")]);
    server.set(
        SyncTable::Queue,
        vec![queue_row("q-a", "a", &at(2)), queue_row("q-b", "b", &at(2))],
    );
    server.set(
        SyncTable::TagLinks,
        vec![tag_link("l-a", "a", &at(2)), tag_link("l-b", "b", &at(2))],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let queue = |store: &TestStore| -> Vec<String> {
        store
            .snapshot()
            .queue
            .iter()
            .map(|e| e.id.clone())
            .collect()
    };
    assert_eq!(sorted(queue(&store)), ["q-a", "q-b"]);

    // A teammate takes b out of my queue and a tag off a; a new link lands.
    server.set(SyncTable::Queue, vec![queue_row("q-a", "a", &at(2))]);
    server.graves(SyncTable::Queue, &[("q-b", &at(20))]);
    server.set(
        SyncTable::TagLinks,
        vec![tag_link("l-b", "b", &at(2)), tag_link("l-c", "a", &at(21))],
    );
    server.graves(SyncTable::TagLinks, &[("l-a", &at(20))]);
    server.clear_reads();
    store.sync_now().await;
    settled(&store).await;

    let read = server
        .reads()
        .into_iter()
        .find(|r| r.table == SyncTable::Queue)
        .unwrap();
    assert_eq!(read.since, Some(stamp_minus(&at(2), LAG)));
    assert_eq!(queue(&store), ["q-a"]);
    let links: Vec<String> = store
        .snapshot()
        .tag_links
        .iter()
        .map(|l| l.id.clone())
        .collect();
    assert_eq!(sorted(links), ["l-b", "l-c"]);
}

#[tokio::test]
async fn a_database_without_tombstones_answers_whole_and_the_copy_follows_it() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    server.set(
        SyncTable::Relations,
        vec![relation("r-1", &at(2)), relation("r-2", &at(2))],
    );
    server.whole_only(SyncTable::Relations);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let relations = |store: &TestStore| -> Vec<String> {
        store
            .snapshot()
            .relations
            .iter()
            .map(|r| r.id.clone())
            .collect()
    };
    assert_eq!(sorted(relations(&store)), ["r-1", "r-2"]);
    // r-2 deleted for real, and no tombstone to say so: the whole answer does.
    server.set(SyncTable::Relations, vec![relation("r-1", &at(2))]);
    store.sync_now().await;
    settled(&store).await;
    assert_eq!(relations(&store), ["r-1"]);
}

#[tokio::test]
async fn a_tombstone_older_than_a_row_the_copy_got_since_doesnt_take_it_away() {
    let server = Fake::new();
    server.set(SyncTable::Tasks, vec![task("a")]);
    server.set(SyncTable::Queue, vec![queue_row("q-a", "a", &at(2))]);
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    // Live: my queue op re-added it after the delete the delta is about to report.
    store.apply_live(
        SyncTable::Queue,
        LiveChange::Upsert(queue_row("q-new", "a", &at(25))),
    );
    server.set(SyncTable::Queue, vec![queue_row("q-new", "a", &at(25))]);
    server.graves(SyncTable::Queue, &[("q-a", &at(20))]);
    store.sync_now().await;
    settled(&store).await;
    let queue: Vec<String> = store
        .snapshot()
        .queue
        .iter()
        .map(|e| e.id.clone())
        .collect();
    assert_eq!(queue, ["q-new"]);
}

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

// ── archived projects ride apart (TV-U6) ────────────────────────────────────

#[tokio::test]
async fn sets_an_archived_project_and_its_tasks_apart_and_keeps_each_lists_identity() {
    use std::sync::Arc;
    let server = Fake::new();
    server.set(
        SyncTable::Buckets,
        vec![
            with(project("inbox-mine"), json!({"is_system": true})),
            project("live"),
            with(project("old"), json!({"archived_at": at(2)})),
        ],
    );
    server.set(
        SyncTable::Tasks,
        vec![
            with(task("t-live"), json!({"bucket_id": "live"})),
            with(task("t-old"), json!({"bucket_id": "old"})),
        ],
    );
    let (_dir, copies) = copies();
    let (store, _hold) = make_store(&server, &copies);
    settled(&store).await;
    let ids = |v: Vec<String>| v;
    let first = store.snapshot();
    assert_eq!(
        ids(first.buckets.iter().map(|b| b.id.clone()).collect()),
        ["inbox-mine", "live"]
    );
    assert_eq!(
        ids(first
            .archived_buckets
            .iter()
            .map(|b| b.id.clone())
            .collect()),
        ["old"]
    );
    assert_eq!(task_ids(&first), ["t-live"]);
    assert_eq!(
        ids(first.archived_tasks.iter().map(|t| t.id.clone()).collect()),
        ["t-old"]
    );

    // A task edit: both project lists, and the archived tasks, stay the same arrays.
    store.answer(
        SyncTable::Tasks,
        vec![with(
            task("t-live"),
            json!({"bucket_id": "live", "title": "renamed", "updated_at": at(5)}),
        )],
    );
    let second = store.snapshot();
    assert_eq!(second.tasks[0].title, "renamed");
    assert!(Arc::ptr_eq(&second.buckets, &first.buckets));
    assert!(Arc::ptr_eq(
        &second.archived_buckets,
        &first.archived_buckets
    ));
    assert!(Arc::ptr_eq(&second.archived_tasks, &first.archived_tasks));

    // A project rename (the archived set unchanged): both task lists stay.
    store.answer(
        SyncTable::Buckets,
        vec![with(
            project("live"),
            json!({"name": "Live!", "updated_at": at(6)}),
        )],
    );
    let third = store.snapshot();
    assert_eq!(
        third
            .buckets
            .iter()
            .find(|b| b.id == "live")
            .map(|b| b.name.as_str()),
        Some("Live!")
    );
    assert!(Arc::ptr_eq(&third.tasks, &second.tasks));
    assert!(Arc::ptr_eq(&third.archived_tasks, &second.archived_tasks));
}
