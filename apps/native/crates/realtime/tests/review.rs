//! NT-7 review: the validator's findings on the Realtime client, each a case against the
//! in-process server.
//!
//! The traps: two channels on one topic must not share an entry (dropping the old one silenced
//! the new); a token refreshed while a join is in flight must still reach the channel; a change
//! the server couldn't build is a read, not a row; a wake checks the socket at once.

use std::time::Duration;

use futures::StreamExt;
use moduo_realtime::testing::FakeServer;
use moduo_realtime::{Channel, ChannelEvent, Client, Config, PostgresChanges};
use serde_json::{json, Value};

const WAIT: Duration = Duration::from_secs(5);

fn config(server: &FakeServer, heartbeat: Duration) -> Config {
    Config {
        heartbeat,
        backoff: vec![Duration::from_millis(50)],
        ..Config::new(&server.url(), "anon-key")
    }
}

fn binding() -> Vec<PostgresChanges> {
    vec![PostgresChanges {
        event: "*".into(),
        schema: "public".into(),
        table: "tasks".into(),
        filter: None,
    }]
}

async fn within<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::time::timeout(WAIT, f).await.expect("in time")
}

async fn next(channel: &mut Channel) -> ChannelEvent {
    within(channel.next()).await.expect("open")
}

fn change(topic: &str, errors: Value) -> Value {
    json!({
        "topic": topic, "event": "postgres_changes", "ref": null,
        "payload": {"ids": [1], "data": {
            "schema": "public", "table": "tasks", "type": "UPDATE",
            "commit_timestamp": "2026-10-11T10:00:00Z",
            "record": {"id": "t1"}, "old_record": {"id": "t1"}, "columns": [], "errors": errors,
        }},
    })
}

#[tokio::test]
async fn dropping_an_old_channel_on_a_reopened_topic_keeps_the_new_one() {
    let server = FakeServer::start().await;
    let client = Client::connect(config(&server, Duration::from_secs(30)), None);
    let mut old = client.channel("t", binding());
    let mut conn = within(server.accept()).await;
    let j1 = within(conn.recv()).await.unwrap();
    conn.reply_ok(&j1, json!({})).await;
    assert_eq!(
        next(&mut old).await,
        ChannelEvent::Subscribed { rejoin: false }
    );

    let mut new = client.channel("t", binding());
    let j2 = within(conn.recv()).await.unwrap();
    assert_eq!(j2["event"], "phx_join");
    conn.reply_ok(&j2, json!({})).await;
    assert_eq!(
        next(&mut new).await,
        ChannelEvent::Subscribed { rejoin: false }
    );

    drop(old);
    let leave = within(conn.recv()).await.unwrap();
    assert_eq!(leave["event"], "phx_leave");
    assert_eq!(
        leave["join_ref"], j1["join_ref"],
        "the old channel leaves with its own join"
    );

    conn.send(change("realtime:t", Value::Null)).await;
    assert!(matches!(next(&mut new).await, ChannelEvent::Change(_)));
}

#[tokio::test]
async fn a_token_refreshed_during_a_join_reaches_the_channel() {
    let server = FakeServer::start().await;
    let client = Client::connect(config(&server, Duration::from_secs(30)), Some("old".into()));
    let mut channel = client.channel("t", binding());
    let mut conn = within(server.accept()).await;
    let join = within(conn.recv()).await.unwrap();
    assert_eq!(join["payload"]["access_token"], "old");
    client.set_auth("new".into());
    // Let the refresh reach the socket task before the join is accepted.
    tokio::time::sleep(Duration::from_millis(50)).await;
    conn.reply_ok(&join, json!({})).await;
    assert_eq!(
        next(&mut channel).await,
        ChannelEvent::Subscribed { rejoin: false }
    );
    let frames = conn.idle(Duration::from_millis(200)).await;
    let pushed: Vec<&Value> = frames
        .iter()
        .filter(|f| f["event"] == "access_token")
        .collect();
    assert!(!pushed.is_empty(), "{frames:?}");
    assert_eq!(pushed.last().unwrap()["payload"]["access_token"], "new");
    assert_eq!(pushed.last().unwrap()["join_ref"], join["join_ref"]);
}

#[tokio::test]
async fn a_change_with_errors_asks_for_a_read() {
    let server = FakeServer::start().await;
    let client = Client::connect(config(&server, Duration::from_secs(30)), None);
    let mut channel = client.channel("t", binding());
    let mut conn = within(server.accept()).await;
    let join = within(conn.recv()).await.unwrap();
    conn.reply_ok(&join, json!({})).await;
    next(&mut channel).await;
    conn.send(change(
        "realtime:t",
        json!(["Error 413: Payload Too Large"]),
    ))
    .await;
    assert!(matches!(next(&mut channel).await, ChannelEvent::Missed(_)));
}

#[tokio::test]
async fn a_wake_drops_a_silent_socket_without_waiting_for_the_heartbeat() {
    let server = FakeServer::start().await;
    // A heartbeat far away: only the wake can notice the silence in time.
    let client = Client::connect(config(&server, Duration::from_secs(600)), None);
    let mut channel = client.channel("t", binding());
    let mut conn = within(server.accept()).await;
    let join = within(conn.recv()).await.unwrap();
    conn.reply_ok(&join, json!({})).await;
    next(&mut channel).await;

    conn.answer_heartbeats = false;
    client.network_changed();
    // The wake's heartbeat goes unanswered; a second wake finds it so and reconnects.
    tokio::time::sleep(Duration::from_millis(100)).await;
    client.network_changed();
    let mut again = within(server.accept()).await;
    let rejoin = within(again.recv()).await.unwrap();
    assert_eq!(rejoin["event"], "phx_join");
    drop(conn);
}
