//! NB-1: `SupabaseTasks`, the store's port (`TasksServer`) answered by the signed-in client.
//!
//! The traps: a lost network and a refusal mean different things to the store (Offline at once
//! versus "not up to date"), so every client error is one of the two; and a database from before
//! TV-D11b's migration can't read a hard-delete table's changes, so its delta reads whole.

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::{Client, Error};
use moduo_tasks_store::reads::{ReadInput, SyncTable};
use moduo_tasks_store::store::{ServerError, StatusOp, TasksServer};
use moduo_tasks_supabase::{server_error, SupabaseTasks};
use serde_json::{json, Value};

async fn signed_in(fake: &Fake) -> SupabaseTasks {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "pub-key",
        store,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    SupabaseTasks::new(Client::new(&fake.url, "pub-key", auth))
}

fn has_param(query: &str, key: &str, value: &str) -> bool {
    url::form_urlencoded::parse(query.as_bytes()).any(|(k, v)| k == key && v == value)
}

#[test]
fn a_client_error_maps_to_network_or_refused() {
    assert_eq!(server_error(Error::Network), ServerError::Network);
    let refused = Error::Refused {
        status: 403,
        code: Some("42501".into()),
        message: "permission denied for table tasks".into(),
        details: None,
        hint: None,
    };
    assert_eq!(
        server_error(refused),
        ServerError::Refused("permission denied for table tasks".into()),
        "a refusal carries the server's own words"
    );
    for other in [
        Error::NotFound,
        Error::SignedOut,
        Error::ReadOnly,
        Error::Decode("bad row".into()),
    ] {
        let said = other.to_string();
        assert_eq!(
            server_error(other),
            ServerError::Refused(said),
            "anything else is a refusal with its message"
        );
    }
}

#[tokio::test]
async fn a_read_answers_the_rows_and_is_not_whole() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/tags",
        200,
        r#"[{"id":"g1","workspace_id":"w1","updated_at":"2026-12-01T00:00:00Z"}]"#,
    );
    let server = signed_in(&fake).await;
    let out = server
        .read(ReadInput::new("w1", SyncTable::Tags))
        .await
        .unwrap();
    assert_eq!(out.rows.len(), 1);
    assert!(!out.whole);
}

#[tokio::test]
async fn a_delta_from_before_the_tombstones_migration_reads_the_table_whole() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/task_queue",
        200,
        r#"[{"id":"q1","workspace_id":"w1","user_id":"u1","task_id":"t1","position":"a"}]"#,
    );
    fake.answer(
        "/rest/v1/sync_tombstones",
        404,
        r#"{"code":"PGRST205","message":"Could not find the table 'public.sync_tombstones' in the schema cache"}"#,
    );
    let server = signed_in(&fake).await;
    let since = "2026-11-28T09:00:00+00:00";
    let out = server
        .read(ReadInput::new("w1", SyncTable::Queue).since(since))
        .await
        .unwrap();
    assert!(out.whole, "the copy follows a whole read");
    assert_eq!(out.rows.len(), 1);
    let reads: Vec<_> = fake
        .all()
        .into_iter()
        .filter(|s| s.path == "/rest/v1/task_queue")
        .collect();
    assert_eq!(reads.len(), 2);
    assert!(has_param(
        &reads[0].query,
        "updated_at",
        &format!("gte.{since}")
    ));
    assert!(
        !reads[1].query.contains("updated_at=gte"),
        "the second read has no stamp"
    );
}

#[tokio::test]
async fn a_refused_read_carries_the_servers_words_and_is_sent_once() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tags", 503, r#"{"message":"down"}"#);
    let server = signed_in(&fake).await;
    let err = server
        .read(ReadInput::new("w1", SyncTable::Tags))
        .await
        .unwrap_err();
    assert_eq!(err, ServerError::Refused("down".into()));
    assert_eq!(
        fake.count("/rest/v1/tags"),
        1,
        "the store retries, never the adapter"
    );
}

#[tokio::test]
async fn the_outbox_writes_send_the_web_clients_names() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/rpc/tasks_op_set_status",
        200,
        r#"[{"id":"t1","status":"done"}]"#,
    );
    fake.answer(
        "/rest/v1/rpc/tasks_op_queue_add",
        200,
        r#"[{"id":"q1","task_id":"t1"}]"#,
    );
    let server = signed_in(&fake).await;
    let row = server
        .set_status(
            "w1",
            &StatusOp {
                task_id: "t1".into(),
                status: "done".into(),
                recurrence: None,
                position: Some("a0".into()),
            },
        )
        .await
        .unwrap();
    assert_eq!(row["status"], "done");
    let sent: Value =
        serde_json::from_str(&fake.last("/rest/v1/rpc/tasks_op_set_status").unwrap().body).unwrap();
    assert_eq!(
        sent,
        json!({
            "p_workspace_id": "w1",
            "p_task_id": "t1",
            "p_status": "done",
            "p_recurrence": null,
            "p_position": "a0",
        })
    );
    let queue = server.queue_add("w1", "t1").await.unwrap();
    assert_eq!(queue.len(), 1);
    let sent: Value =
        serde_json::from_str(&fake.last("/rest/v1/rpc/tasks_op_queue_add").unwrap().body).unwrap();
    assert_eq!(
        sent,
        json!({"p_workspace_id": "w1", "p_task_id": "t1", "p_at": "end"})
    );
}

#[tokio::test]
async fn an_op_that_answers_nothing_is_a_refusal() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/rpc/tasks_op_set_status", 200, "[]");
    let server = signed_in(&fake).await;
    let err = server
        .set_status(
            "w1",
            &StatusOp {
                task_id: "t1".into(),
                status: "done".into(),
                recurrence: None,
                position: None,
            },
        )
        .await
        .unwrap_err();
    assert_eq!(
        err,
        ServerError::Refused("The operation returned nothing.".into())
    );
}
