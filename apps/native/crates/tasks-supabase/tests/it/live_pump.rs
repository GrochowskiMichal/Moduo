//! NT-7 review: what Realtime hears reaches the store. `pump_live` is the loop the app runs
//! beside a store (wired into the window by NT-14): each event goes to `Store::on_live`, then
//! `Store::run` does what it asked.
//!
//! The trap: without the pump every channel is open and nothing lands.

use crate::store_support as support;

use std::time::Duration;

use moduo_realtime::testing::FakeServer;
use moduo_realtime::{Client, Config};
use moduo_tasks_supabase::live::{pump_live, TasksLive};
use serde_json::json;
use support::*;

const T1: &str = "22222222-2222-4222-8222-222222222222";
const WAIT: Duration = Duration::from_secs(5);

#[tokio::test]
async fn a_change_the_server_pushes_lands_in_the_snapshot() {
    let fake = Fake::new();
    let (_dir, copies) = copies();
    let store = new_store(&fake, &copies, timing());
    let _hold = store.acquire();
    settled(&store).await;

    let server = FakeServer::start().await;
    let config = Config {
        heartbeat: Duration::from_secs(30),
        backoff: vec![Duration::from_millis(50)],
        ..Config::new(&server.url(), "anon-key")
    };
    let client = Client::connect(config, Some("tok".into()));
    let mut live = TasksLive::open(&client, WS, ME);

    let script = async {
        let mut conn = server.accept().await;
        for _ in 0..5 {
            let join = conn.recv().await.unwrap();
            conn.reply_ok(&join, json!({"postgres_changes": []})).await;
        }
        let row = with(task(T1), json!({"title": "From a teammate"}));
        conn.send(json!({
            "topic": format!("realtime:tasks-db:{WS}:{ME}"), "event": "postgres_changes",
            "ref": null, "payload": {"ids": [1], "data": {
                "schema": "public", "table": "tasks", "type": "INSERT",
                "commit_timestamp": "2026-10-11T10:00:00Z", "record": row, "old_record": {},
                "columns": [], "errors": null,
            }},
        }))
        .await;
        while task_ids(&store.snapshot()) != [T1] {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        conn
    };
    let pump = pump_live(&store, &mut live);
    let conn = tokio::time::timeout(WAIT, async {
        tokio::select! {
            () = pump => panic!("the pump ended while the socket was open"),
            conn = script => conn,
        }
    })
    .await
    .expect("the change landed in time");
    assert_eq!(store.snapshot().tasks[0].title, "From a teammate");
    drop(conn);
}
