//! NT-7: live changes into the Tasks store, ported one to one from
//! `apps/app/src/features/tasks/live.test.ts` (18) and `realtime.test.ts` (2). The TS bundle and
//! queue merges (`mergeBundle`, `mergeQueue`) are the store's live landing here (`store.ts`
//! `onLive`, :1483-1510), so those cases drive `Store::on_live` and read the snapshot; the
//! channel cases run `TasksLive` against the in-process Realtime server.
//!
//! Not ported, and why (also in the NT-7 report):
//!   - `swapTemp` "never leaves two copies when the insert's echo landed before the response":
//!     temporary ids are NT-8's writes; the store has none yet.
//!   - `LiveGate` (5) and `trackTaskCalls` (1): the web store no longer uses the gate (only
//!     `live.ts` names it); a pending write rides as an overlay and a live row lands by its server
//!     stamp, so there is nothing to hold back.
//!   - `listenTasksLive`'s ref count across surfaces: one store per person and workspace holds
//!     the one `TasksLive` (the registry counts the holds). The focus, online and visibility
//!     resyncs belong to the app's window, which calls `Store::on_live` with `Return`.
//!
//! The traps: a delete carries only the old primary key and reaches everyone; an echo of our own
//! save never puts an older value back; a channel naming an unpublished table silences the rest.

use crate::store_support as support;

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use moduo_contracts::vocab::AccessChangeResource;
use moduo_realtime::testing::{FakeConn, FakeServer};
use moduo_realtime::{Change, Client, Config};
use moduo_sync_kernel::stamps::{is_newer, timestamp_micros};
use moduo_tasks_store::live::{LiveTable, ResyncReason, TasksLiveEvent};
use moduo_tasks_store::reads::AccessChange;
use moduo_tasks_store::store::LiveChange;
use moduo_tasks_supabase::live::{parse_live_change, TasksLive};
use serde_json::{json, Value};
use support::*;

const T1: &str = "22222222-2222-4222-8222-222222222222";
const B1: &str = "33333333-3333-4333-8333-333333333333";
const U2: &str = "u-two";
const WAIT: Duration = Duration::from_secs(5);

fn payload(event_type: &str, new: Value, old: Value) -> Change {
    Change {
        event_type: event_type.into(),
        new,
        old,
        ..Change::default()
    }
}

fn task_row(over: Value) -> Value {
    with(
        task(T1),
        with(
            json!({
                "bucket_id": B1, "title": "Write the brief", "position": "000000mh34",
                "created_at": "2026-10-08 10:00:00.000000+00",
                "updated_at": "2026-10-08 10:00:00.000000+00",
            }),
            over,
        ),
    )
}

fn task_change(over: Value) -> TasksLiveEvent {
    let change = parse_live_change(
        LiveTable::Tasks,
        &payload("UPDATE", task_row(over), json!({})),
    )
    .expect("parsed");
    TasksLiveEvent::Change(LiveTable::Tasks, change)
}

fn delete(table: LiveTable, id: &str) -> TasksLiveEvent {
    TasksLiveEvent::Change(table, LiveChange::Delete(id.into()))
}

/// A held store whose first read is in (an empty workspace).
async fn loaded() -> (Fake, Rc<TestStore>) {
    let server = Fake::new();
    let (dir, copies) = copies();
    // Kept for the test's length: the folder and the hold outlive every assertion.
    std::mem::forget(dir);
    let store = new_store(&server, &copies, timing());
    std::mem::forget(store.acquire());
    settled(&store).await;
    assert!(store.snapshot().loaded);
    (server, store)
}

// ── timestamps ──────────────────────────────────────────────────────────────

#[test]
fn reads_realtimes_and_postgrests_formats_to_the_microsecond() {
    let a = timestamp_micros(Some("2026-10-08 20:05:25.123456+00"));
    let b = timestamp_micros(Some("2026-10-08T20:05:25.123456+00:00"));
    assert_eq!(a, b);
    assert_eq!(
        timestamp_micros(Some("2026-10-08T20:05:25.123457Z")).unwrap() - a.unwrap(),
        1
    );
    assert_eq!(
        timestamp_micros(Some("2026-10-08T22:05:25.123456+02:00")),
        a
    );
}

#[test]
fn orders_saves_that_land_in_the_same_millisecond() {
    assert!(is_newer(
        Some("2026-10-08 10:00:00.000002+00"),
        Some("2026-10-08T10:00:00.000001+00:00")
    ));
    assert!(!is_newer(
        Some("2026-10-08 10:00:00.000001+00"),
        Some("2026-10-08T10:00:00.000001+00:00")
    ));
}

// ── parseLiveChange ─────────────────────────────────────────────────────────

#[test]
fn maps_an_insert_or_update_to_the_row_a_delete_to_its_id() {
    let up = parse_live_change(
        LiveTable::Tasks,
        &payload("INSERT", task_row(json!({})), json!({})),
    );
    match up {
        Some(LiveChange::Upsert(row)) => {
            assert_eq!(row["id"], T1);
            assert_eq!(row["title"], "Write the brief");
        }
        other => panic!("expected an upsert, got {other:?}"),
    }
    assert_eq!(
        parse_live_change(
            LiveTable::TagLinks,
            &payload("DELETE", json!({}), json!({"id": T1}))
        ),
        Some(LiveChange::Delete(T1.into()))
    );
}

#[test]
fn ignores_what_it_cant_read() {
    assert_eq!(
        parse_live_change(
            LiveTable::Tasks,
            &payload("UPDATE", json!({"id": 3}), json!({}))
        ),
        None
    );
    assert_eq!(
        parse_live_change(LiveTable::Tasks, &payload("DELETE", json!({}), json!({}))),
        None
    );
    assert_eq!(
        parse_live_change(LiveTable::Tasks, &payload("TRUNCATE", json!({}), json!({}))),
        None
    );
}

// ── mergeBundle (D5-1): the store's live landing ─────────────────────────────

#[tokio::test]
async fn adds_a_teammates_new_task_and_applies_a_newer_edit() {
    let (_server, store) = loaded().await;
    store.on_live(task_change(json!({})));
    assert_eq!(task_ids(&store.snapshot()), [T1]);
    store.on_live(task_change(
        json!({"title": "Write the brief v2", "updated_at": "2026-10-08 10:00:05+00"}),
    ));
    assert_eq!(store.snapshot().tasks[0].title, "Write the brief v2");
}

#[tokio::test]
async fn drops_an_older_or_identical_row_our_own_echo_without_a_new_list() {
    let (_server, store) = loaded().await;
    store.on_live(task_change(
        json!({"title": "Mine", "updated_at": "2026-10-08T10:00:09.000000+00:00"}),
    ));
    let local = store.snapshot().tasks.clone();
    store.on_live(task_change(json!({"updated_at": "2026-10-08 10:00:05+00"})));
    assert!(store.snapshot().tasks.ptr_eq(&local));
    store.on_live(task_change(json!({"updated_at": "2026-10-08 10:00:09+00"})));
    assert!(store.snapshot().tasks.ptr_eq(&local));
    assert_eq!(store.snapshot().tasks[0].title, "Mine");
}

#[tokio::test]
async fn leaves_the_tasks_alone_on_a_tag_link_or_queue_change() {
    let (_server, store) = loaded().await;
    store.on_live(task_change(json!({})));
    let local = store.snapshot().tasks.clone();
    store.on_live(delete(LiveTable::TagLinks, T1));
    store.on_live(delete(LiveTable::TaskQueue, T1));
    assert!(store.snapshot().tasks.ptr_eq(&local));
}

#[tokio::test]
async fn removes_a_task_deleted_softly_or_for_good_by_someone_else() {
    let (_server, store) = loaded().await;
    store.on_live(task_change(json!({})));
    store.on_live(task_change(
        json!({"deleted_at": "2026-10-08 10:01:00+00", "updated_at": "2026-10-08 10:01:00+00"}),
    ));
    assert!(store.snapshot().tasks.is_empty());

    let (_server, store) = loaded().await;
    store.on_live(task_change(json!({})));
    store.on_live(delete(LiveTable::Tasks, T1));
    assert!(store.snapshot().tasks.is_empty());

    // A deleted row we never had stays absent; a delete for an unknown id is a no-op.
    let (_server, store) = loaded().await;
    store.on_live(task_change(json!({"deleted_at": "2026-10-08 10:01:00+00"})));
    assert!(store.snapshot().tasks.is_empty());
    store.on_live(task_change(json!({})));
    let local = store.snapshot().tasks.clone();
    store.on_live(delete(LiveTable::Tasks, B1));
    assert!(store.snapshot().tasks.ptr_eq(&local));
}

// ── swapTemp ────────────────────────────────────────────────────────────────

#[tokio::test]
async fn keeps_a_teammates_newer_copy_over_the_older_saved_row() {
    let (_server, store) = loaded().await;
    store.on_live(task_change(
        json!({"title": "Mike's", "updated_at": "2026-10-08T10:00:05Z"}),
    ));
    store.answer(
        moduo_tasks_store::reads::SyncTable::Tasks,
        vec![task_row(
            json!({"title": "Mine", "updated_at": "2026-10-08T10:00:00Z"}),
        )],
    );
    let titles: Vec<String> = store
        .snapshot()
        .tasks
        .iter()
        .map(|t| t.title.clone())
        .collect();
    assert_eq!(titles, ["Mike's"]);
}

// ── mergeQueue ──────────────────────────────────────────────────────────────

fn entry(id: &str, user: &str, task_id: &str, position: &str, updated_at: &str) -> TasksLiveEvent {
    let row = json!({
        "id": id, "workspace_id": WS, "user_id": user, "task_id": task_id,
        "position": position, "queued_at": "2026-10-08T10:00:00Z", "updated_at": updated_at,
    });
    let change = parse_live_change(LiveTable::TaskQueue, &payload("INSERT", row, json!({})))
        .expect("parsed");
    TasksLiveEvent::Change(LiveTable::TaskQueue, change)
}

fn queue_ids(store: &TestStore) -> Vec<String> {
    store
        .snapshot()
        .queue
        .iter()
        .map(|e| e.id.clone())
        .collect()
}

#[tokio::test]
async fn keeps_line_up_order_per_person_bytewise() {
    let (_server, store) = loaded().await;
    let at = "2026-10-08T10:00:00Z";
    store.on_live(entry("a", ME, "t-a", "000001", at));
    store.on_live(entry("b", ME, "t-b", "000000", at));
    store.on_live(entry("c", U2, "t-c", "0", at));
    assert_eq!(queue_ids(&store), ["b", "a", "c"]);
}

#[tokio::test]
async fn replaces_a_persons_row_for_the_same_task_and_removes_by_id() {
    let (_server, store) = loaded().await;
    store.on_live(entry("old", ME, T1, "000000mh34", "2026-10-08T10:00:00Z"));
    store.on_live(entry("new", ME, T1, "000000mh34", "2026-10-08T10:00:01Z"));
    assert_eq!(queue_ids(&store), ["new"]);
    let queue = store.snapshot().queue.clone();
    store.on_live(task_change(json!({})));
    assert!(Arc::ptr_eq(&store.snapshot().queue, &queue));
    store.on_live(delete(LiveTable::TaskQueue, "new"));
    assert!(queue_ids(&store).is_empty());
}

// ── the store's routing (store.ts onLive :1483-1510) ─────────────────────────

#[tokio::test]
async fn ignores_another_workspaces_row_and_reads_again_on_a_project_change() {
    let (server, store) = loaded().await;
    store.on_live(task_change(json!({"workspace_id": "ws-other"})));
    assert!(store.snapshot().tasks.is_empty());

    server.clear_reads();
    store.on_live(TasksLiveEvent::Change(
        LiveTable::Buckets,
        LiveChange::Upsert(project("p-1")),
    ));
    settled(&store).await;
    assert!(!server.reads().is_empty(), "a project change reads again");

    server.clear_reads();
    store.on_live(TasksLiveEvent::Resync(ResyncReason::Reconnect));
    settled(&store).await;
    assert!(!server.reads().is_empty(), "a resync reads again");

    store.on_live(TasksLiveEvent::Access(AccessChange {
        id: "1".into(),
        resource_type: AccessChangeResource::Task,
        resource_id: "t9".into(),
        changed_at: at(30),
    }));
    settled(&store).await;
    assert!(server.read_by_id(moduo_tasks_store::reads::SyncTable::Tasks, "t9") > 0);
}

// ── listenTasksLive (realtime.test.ts) ──────────────────────────────────────

fn rt_config(server: &FakeServer) -> Config {
    Config {
        heartbeat: Duration::from_secs(30),
        backoff: vec![Duration::from_millis(50)],
        ..Config::new(&server.url(), "anon-key")
    }
}

async fn within<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::time::timeout(WAIT, f).await.expect("in time")
}

async fn joins(conn: &mut FakeConn, n: usize) -> Vec<Value> {
    let mut out = Vec::new();
    for _ in 0..n {
        let join = within(conn.recv()).await.unwrap();
        assert_eq!(join["event"], "phx_join");
        conn.reply_ok(&join, json!({"postgres_changes": []})).await;
        out.push(join);
    }
    out
}

fn tables_of(join: &Value) -> Vec<String> {
    join["payload"]["config"]["postgres_changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["table"].as_str().unwrap().to_string())
        .collect()
}

async fn push(
    conn: &mut FakeConn,
    topic: &str,
    table: &str,
    kind: &str,
    record: Value,
    old: Value,
) {
    conn.send(json!({
        "topic": format!("realtime:{topic}"), "event": "postgres_changes", "ref": null,
        "payload": {"ids": [1], "data": {
            "schema": "public", "table": table, "type": kind,
            "commit_timestamp": "2026-10-11T10:00:00Z", "record": record, "old_record": old,
            "columns": [], "errors": null,
        }},
    }))
    .await;
}

async fn next(live: &mut TasksLive) -> TasksLiveEvent {
    within(live.next()).await.expect("open")
}

#[tokio::test]
async fn opens_one_channel_per_workspace_filtered_by_it_and_closes_with_its_holder() {
    let server = FakeServer::start().await;
    let client = Client::connect(rt_config(&server), Some("tok".into()));
    let mut live = TasksLive::open(&client, "ws-1", "me");
    let mut conn = within(server.accept()).await;
    conn.answer_heartbeats = true;
    let frames = joins(&mut conn, 5).await;
    let topics: Vec<&str> = frames
        .iter()
        .map(|f| f["topic"].as_str().unwrap())
        .collect();
    // The main channel, then one each for the side tables, then the grant feed.
    assert_eq!(
        topics,
        [
            "realtime:tasks-db:ws-1:me",
            "realtime:tasks-db:task_completions:ws-1:me",
            "realtime:tasks-db:agent_sessions:ws-1:me",
            "realtime:tasks-db:attachments:ws-1:me",
            "realtime:tasks-access:ws-1:me",
        ]
    );
    assert_eq!(
        tables_of(&frames[0]),
        [
            "tasks",
            "buckets",
            "tags",
            "tag_links",
            "task_queue",
            "project_statuses",
            "comments",
            "areas",
            "sections",
            "teams",
            "team_members",
            "task_sessions",
            "task_reminders",
            "task_waiting",
        ]
    );
    assert_eq!(tables_of(&frames[1]), ["task_completions"]);
    assert_eq!(tables_of(&frames[2]), ["agent_sessions"]);
    assert_eq!(tables_of(&frames[3]), ["attachments"]);
    assert_eq!(tables_of(&frames[4]), ["access_changes"]);
    assert_eq!(
        frames[4]["payload"]["config"]["postgres_changes"][0]["event"],
        "INSERT"
    );
    for frame in &frames {
        for b in frame["payload"]["config"]["postgres_changes"]
            .as_array()
            .unwrap()
        {
            assert_eq!(b["filter"], "workspace_id=eq.ws-1");
            assert_eq!(b["schema"], "public");
        }
    }

    let main = "tasks-db:ws-1:me";
    push(
        &mut conn,
        main,
        "tag_links",
        "DELETE",
        Value::Null,
        json!({"id": "l1"}),
    )
    .await;
    assert_eq!(next(&mut live).await, delete(LiveTable::TagLinks, "l1"));
    // Unreadable payloads are dropped.
    push(
        &mut conn,
        main,
        "tasks",
        "UPDATE",
        json!({"id": 1}),
        Value::Null,
    )
    .await;

    // A completion lands like any change; a grant feed row says who sees what changed.
    push(
        &mut conn,
        "tasks-db:task_completions:ws-1:me",
        "task_completions",
        "INSERT",
        json!({
            "id": "c1", "workspace_id": "ws-1", "task_id": "t1", "user_id": "me",
            "completed_at": "2026-10-11T10:00:00+00:00", "cycle_key": "2026-10-11",
            "updated_at": "2026-10-11T10:00:00+00:00", "deleted_at": null,
        }),
        Value::Null,
    )
    .await;
    match next(&mut live).await {
        TasksLiveEvent::Change(LiveTable::TaskCompletions, LiveChange::Upsert(row)) => {
            assert_eq!(row["id"], "c1");
            assert_eq!(row["task_id"], "t1");
        }
        other => panic!("expected a completion, got {other:?}"),
    }
    push(
        &mut conn,
        "tasks-access:ws-1:me",
        "access_changes",
        "INSERT",
        json!({"id": 7, "resource_type": "task", "resource_id": "t9", "changed_at": "2026-10-11T10:01:00+00:00"}),
        Value::Null,
    )
    .await;
    assert_eq!(
        next(&mut live).await,
        TasksLiveEvent::Access(AccessChange {
            id: "7".into(),
            resource_type: AccessChangeResource::Task,
            resource_id: "t9".into(),
            changed_at: "2026-10-11T10:01:00+00:00".into(),
        })
    );

    // Closing leaves every channel.
    drop(live);
    let mut left = Vec::new();
    for _ in 0..5 {
        let frame = within(conn.recv()).await.unwrap();
        assert_eq!(frame["event"], "phx_leave");
        left.push(frame["topic"].as_str().unwrap().to_string());
    }
    left.sort();
    let mut want: Vec<String> = topics.iter().map(|t| t.to_string()).collect();
    want.sort();
    assert_eq!(left, want);

    // A fresh holder opens fresh channels.
    let _again = TasksLive::open(&client, "ws-1", "me");
    assert_eq!(joins(&mut conn, 5).await.len(), 5);
}

#[tokio::test]
async fn asks_for_a_refetch_on_rejoin_not_the_first_join() {
    let server = FakeServer::start().await;
    let client = Client::connect(rt_config(&server), None);
    let mut live = TasksLive::open(&client, "ws-2", "me");
    let mut conn = within(server.accept()).await;
    conn.answer_heartbeats = true;
    joins(&mut conn, 5).await;
    // The first join is the initial load's job.
    assert!(
        tokio::time::timeout(Duration::from_millis(150), live.next())
            .await
            .is_err()
    );

    // The server errors the main channel: the client rejoins it, and asks for a refetch.
    conn.send(json!({"topic": "realtime:tasks-db:ws-2:me", "event": "phx_error", "payload": {}, "ref": null}))
        .await;
    let rejoin = within(conn.recv()).await.unwrap();
    assert_eq!(rejoin["event"], "phx_join");
    assert_eq!(rejoin["topic"], "realtime:tasks-db:ws-2:me");
    conn.reply_ok(&rejoin, json!({"postgres_changes": []}))
        .await;
    assert_eq!(
        next(&mut live).await,
        TasksLiveEvent::Resync(ResyncReason::Reconnect)
    );
}
