//! NT-7: the Realtime client against an in-process websocket server that plays the frames
//! Supabase Realtime sends (`@supabase/realtime-js` 2.117 `RealtimeChannel.ts` and
//! `RealtimeClient.ts`, protocol vsn 1.0.0). No TS test file covers the socket itself: these are
//! the three cases the block brief (specs/native-tasks.md, NT-7) names.
//!
//! The trap: after sleep or a network change the socket is silently dead. Only the heartbeat
//! notices; then the client reconnects, rejoins every channel, and says the join is a rejoin so
//! the store reads what it missed.

use std::time::{Duration, Instant};

use futures::StreamExt;
use moduo_realtime::testing::FakeServer;
use moduo_realtime::{Channel, ChannelEvent, Client, Config, PostgresChanges};
use serde_json::{json, Value};

const WAIT: Duration = Duration::from_secs(5);

fn config(server: &FakeServer) -> Config {
    Config {
        heartbeat: Duration::from_millis(60),
        backoff: vec![Duration::from_millis(100), Duration::from_millis(300)],
        ..Config::new(&server.url(), "anon-key")
    }
}

fn tasks_binding() -> PostgresChanges {
    PostgresChanges {
        event: "*".into(),
        schema: "public".into(),
        table: "tasks".into(),
        filter: Some("workspace_id=eq.ws-1".into()),
    }
}

async fn next(channel: &mut Channel) -> ChannelEvent {
    tokio::time::timeout(WAIT, channel.next())
        .await
        .expect("an event in time")
        .expect("the channel is open")
}

async fn within<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::time::timeout(WAIT, f).await.expect("in time")
}

#[tokio::test]
async fn join_heartbeat_rejoin_and_resync_after_a_drop() {
    let server = FakeServer::start().await;
    let client = Client::connect(config(&server), Some("token-1".into()));
    let mut channel = client.channel("tasks-db:ws-1:me", vec![tasks_binding()]);

    let mut conn = within(server.accept()).await;
    assert!(
        conn.uri.starts_with("/realtime/v1/websocket?"),
        "{}",
        conn.uri
    );
    assert!(conn.uri.contains("apikey=anon-key"), "{}", conn.uri);
    assert!(conn.uri.contains("vsn=1.0.0"), "{}", conn.uri);

    let join = within(conn.recv()).await.unwrap();
    assert_eq!(join["topic"], "realtime:tasks-db:ws-1:me");
    assert_eq!(join["event"], "phx_join");
    assert_eq!(join["payload"]["access_token"], "token-1");
    assert_eq!(
        join["payload"]["config"]["postgres_changes"],
        json!([{"event": "*", "schema": "public", "table": "tasks", "filter": "workspace_id=eq.ws-1"}])
    );
    conn.reply_ok(&join, json!({"postgres_changes": [{"id": 7, "event": "*", "schema": "public", "table": "tasks", "filter": "workspace_id=eq.ws-1"}]})).await;
    assert_eq!(
        next(&mut channel).await,
        ChannelEvent::Subscribed { rejoin: false }
    );

    // A change reaches the channel, in realtime-js's shape.
    conn.send(json!({
        "topic": "realtime:tasks-db:ws-1:me", "event": "postgres_changes", "ref": null,
        "payload": {"ids": [7], "data": {
            "schema": "public", "table": "tasks", "type": "UPDATE",
            "commit_timestamp": "2026-10-11T10:00:00Z",
            "record": {"id": "t1", "title": "New"}, "old_record": {"id": "t1"}, "columns": [], "errors": null,
        }},
    }))
    .await;
    match next(&mut channel).await {
        ChannelEvent::Change(change) => {
            assert_eq!(change.table, "tasks");
            assert_eq!(change.event_type, "UPDATE");
            assert_eq!(change.new["title"], "New");
            assert_eq!(change.old["id"], "t1");
        }
        other => panic!("expected a change, got {other:?}"),
    }

    // Heartbeats go out on the phoenix topic while answered.
    conn.answer_heartbeats = true;
    let other = conn.idle(Duration::from_millis(200)).await;
    assert!(other.is_empty(), "{other:?}");
    assert!(conn.heartbeats_seen >= 2, "{}", conn.heartbeats_seen);

    // Then the socket goes silent (sleep, a network change): no close, no error.
    conn.answer_heartbeats = false;
    let mut again = within(async {
        loop {
            tokio::select! {
                c = server.accept() => break c,
                _ = conn.idle(Duration::from_millis(50)) => {}
            }
        }
    })
    .await;
    drop(conn);
    assert!(matches!(next(&mut channel).await, ChannelEvent::Error(_)));
    let rejoin = within(again.recv()).await.unwrap();
    assert_eq!(rejoin["event"], "phx_join");
    assert_eq!(rejoin["topic"], "realtime:tasks-db:ws-1:me");
    again
        .reply_ok(&rejoin, json!({"postgres_changes": []}))
        .await;
    // A rejoin may have missed changes: it says so.
    assert_eq!(
        next(&mut channel).await,
        ChannelEvent::Subscribed { rejoin: true }
    );

    // Dropping the channel leaves it.
    drop(channel);
    let leave = within(again.recv()).await.unwrap();
    assert_eq!(leave["event"], "phx_leave");
    assert_eq!(leave["topic"], "realtime:tasks-db:ws-1:me");
}

#[tokio::test]
async fn a_refreshed_token_is_pushed_to_open_channels() {
    let server = FakeServer::start().await;
    let client = Client::connect(config(&server), Some("token-1".into()));
    let mut a = client.channel("a", vec![tasks_binding()]);
    let mut b = client.channel("b", vec![tasks_binding()]);
    let mut conn = within(server.accept()).await;
    conn.answer_heartbeats = true;
    for _ in 0..2 {
        let join = within(conn.recv()).await.unwrap();
        conn.reply_ok(&join, json!({"postgres_changes": []})).await;
    }
    assert_eq!(
        next(&mut a).await,
        ChannelEvent::Subscribed { rejoin: false }
    );
    assert_eq!(
        next(&mut b).await,
        ChannelEvent::Subscribed { rejoin: false }
    );

    client.set_auth("token-2".into());
    let mut topics = Vec::new();
    for _ in 0..2 {
        let frame = within(conn.recv()).await.unwrap();
        assert_eq!(frame["event"], "access_token");
        assert_eq!(frame["payload"], json!({"access_token": "token-2"}));
        topics.push(frame["topic"].as_str().unwrap().to_string());
    }
    topics.sort();
    assert_eq!(topics, ["realtime:a", "realtime:b"]);

    // A channel joined later joins with the new token.
    let _c = client.channel("c", vec![tasks_binding()]);
    let join: Value = within(conn.recv()).await.unwrap();
    assert_eq!(join["topic"], "realtime:c");
    assert_eq!(join["payload"]["access_token"], "token-2");
}

#[tokio::test]
async fn a_closed_socket_reconnects_with_backoff() {
    let server = FakeServer::start().await;
    let client = Client::connect(config(&server), None);
    let mut channel = client.channel("tasks-db:ws-1:me", vec![tasks_binding()]);
    let mut conn = within(server.accept()).await;
    let join = within(conn.recv()).await.unwrap();
    assert!(join["payload"].get("access_token").is_none());
    conn.reply_ok(&join, json!({"postgres_changes": []})).await;
    assert_eq!(
        next(&mut channel).await,
        ChannelEvent::Subscribed { rejoin: false }
    );

    // The server closes the socket.
    conn.close().await;
    let closed = Instant::now();
    assert!(matches!(next(&mut channel).await, ChannelEvent::Error(_)));

    // Each failed attempt waits longer: 100 ms, then 300 ms (the last step repeats).
    within(server.refuse()).await;
    let first = closed.elapsed();
    assert!(first >= Duration::from_millis(100), "{first:?}");
    let refused = Instant::now();
    within(server.refuse()).await;
    let second = refused.elapsed();
    assert!(second >= Duration::from_millis(300), "{second:?}");
    let refused = Instant::now();
    let mut again = within(server.accept()).await;
    let third = refused.elapsed();
    assert!(third >= Duration::from_millis(300), "{third:?}");

    let rejoin = within(again.recv()).await.unwrap();
    assert_eq!(rejoin["event"], "phx_join");
    again
        .reply_ok(&rejoin, json!({"postgres_changes": []}))
        .await;
    assert_eq!(
        next(&mut channel).await,
        ChannelEvent::Subscribed { rejoin: true }
    );
}
