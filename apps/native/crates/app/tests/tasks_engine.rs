//! NT-14 review (NT-7 AC1 end to end): the engine opens a workspace's store against a fake
//! Supabase and a fake Realtime server, a change the server pushes reaches the snapshot the app
//! sees, and sign-out disposes the store so nothing writes the device copy after the wipe.
//!
//! The trap: every piece works alone and the wiring between them drops the change, or a store that
//! outlives sign-out writes the copy back after it was wiped.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use moduo_app::tasks_data::LiveOutboxes;
use moduo_app::tasks_engine::{LiveConfig, TasksEngine};
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_realtime::testing::FakeServer;
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_store::device_copy::DeviceCopies;
use serde_json::{json, Value};

const WS: &str = "ws-1";
const ME: &str = "u-me";
const T1: &str = "22222222-2222-4222-8222-222222222222";
const T2: &str = "33333333-3333-4333-8333-333333333333";
const WAIT: Duration = Duration::from_secs(10);

const TABLES: &[&str] = &[
    "tasks",
    "buckets",
    "areas",
    "sections",
    "tags",
    "tag_links",
    "task_relations",
    "project_statuses",
    "teams",
    "team_members",
    "task_views",
    "task_queue",
    "task_waiting",
    "task_reminders",
    "task_completions",
    "task_sessions",
    "access_changes",
    "sync_tombstones",
    "comments",
    "attachments",
    "agent_sessions",
];

fn at(minute: u32) -> String {
    format!("2026-10-11T10:{minute:02}:00.000000+00:00")
}

fn task(id: &str, title: &str) -> Value {
    json!({
        "id": id, "workspace_id": WS, "number": null, "owner_id": ME, "assignee_id": ME,
        "creator_unknown": false, "bucket_id": "inbox", "parent_id": null, "title": title,
        "description": "", "due_date": null, "due_on": null, "due_time": null,
        "scheduled_at": null, "duration_minutes": null, "time_spent_seconds": 0,
        "recurrence": null, "energy_level": null, "priority": null, "status": "todo",
        "status_id": null, "status_category": "todo", "completed_at": null,
        "completed_by": null, "committed_for": null, "commit_order": null,
        "reschedule_count": 0, "position": id, "created_at": at(0), "updated_at": at(1),
        "deleted_at": null,
    })
}

fn change(row: Value) -> Value {
    json!({
        "topic": format!("realtime:tasks-db:{WS}:{ME}"), "event": "postgres_changes",
        "ref": null, "payload": {"ids": [1], "data": {
            "schema": "public", "table": "tasks", "type": "INSERT",
            "commit_timestamp": "2026-10-11T10:00:00Z", "record": row, "old_record": {},
            "columns": [], "errors": null,
        }},
    })
}

/// A data folder of the test's own: the engine's device copies live under it.
fn data_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-tasks-engine-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

async fn signed_in(url: &str) -> Arc<Auth> {
    let keychain = Arc::new(MemoryStore::default());
    keychain
        .save(&AuthSession {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: ME.into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        url,
        "k",
        keychain,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    auth
}

/// Whether the device copy holds a row with this id (read as a fresh process would).
fn in_copy(dir: &std::path::Path, id: &str) -> bool {
    let read = futures::executor::block_on(DeviceCopies::open(dir.to_path_buf()).read(ME, WS));
    format!("{:?}", read.ok().flatten()).contains(id)
}

async fn until(what: &str, mut ok: impl FnMut() -> bool) {
    let start = Instant::now();
    while !ok() {
        assert!(start.elapsed() < WAIT, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_pushed_change_reaches_the_app_and_sign_out_stops_the_copy() {
    let dir = data_dir();
    let copy = DeviceCopies::file_of(&dir, ME).expect("a copy path");
    let fake = Fake::start().await;
    for t in TABLES {
        fake.answer(&format!("/rest/v1/{t}"), 200, "[]");
    }
    let auth = signed_in(&fake.url).await;
    let client = Client::new(&fake.url, "k", auth);
    let server = FakeServer::start().await;

    let (engine, _events) = TasksEngine::start_in(LiveOutboxes::default(), Some(dir.clone()));
    let mut feed = engine.open(
        ME,
        WS,
        client,
        LiveConfig {
            url: server.url(),
            publishable_key: "k".into(),
            access_token: Some("at-1".into()),
        },
    );

    let mut conn = tokio::time::timeout(WAIT, server.accept())
        .await
        .expect("the socket opened");
    for _ in 0..5 {
        let join = tokio::time::timeout(WAIT, conn.recv())
            .await
            .expect("a join")
            .unwrap();
        conn.reply_ok(&join, json!({"postgres_changes": []})).await;
    }
    until("the first load", || feed.borrow().loaded).await;
    until("the first copy write", || copy.exists()).await;

    conn.send(change(task(T1, "From a teammate"))).await;
    let start = Instant::now();
    loop {
        let s = feed.borrow_and_update().clone();
        if s.tasks.iter().any(|t| t.id == T1) {
            assert_eq!(
                s.tasks.iter().find(|t| t.id == T1).unwrap().title,
                "From a teammate"
            );
            break;
        }
        assert!(
            start.elapsed() < WAIT,
            "the pushed change never reached the app"
        );
        let _ = tokio::time::timeout(Duration::from_millis(100), feed.changed()).await;
    }

    until("the change in the copy", || in_copy(&dir, T1)).await;

    // A second change makes a copy write due, then sign-out lands before it.
    conn.send(change(task(T2, "Just before sign-out"))).await;
    until("the second change", || {
        feed.borrow().tasks.iter().any(|t| t.id == T2)
    })
    .await;
    tokio::time::timeout(WAIT, engine.sign_out(ME))
        .await
        .expect("sign-out resolved")
        .expect("the stores' thread answered");
    tokio::time::sleep(Duration::from_millis(2_000)).await;
    assert!(
        !in_copy(&dir, T2),
        "a disposed store wrote the device copy after sign-out"
    );
}
