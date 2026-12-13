//! NF-25: below the server's minimum build, writes get the read-only refusal and reads pass; an
//! unreadable minimum holds nobody back.

mod common;

use moduo_supabase::testing::{a_minimum_above_this_build, Fake};
use moduo_supabase::{is_below_minimum, Error, READ_ONLY_MESSAGE};

#[tokio::test]
async fn below_the_minimum_writes_get_the_read_only_refusal_and_reads_pass() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tasks", 200, "[]");
    fake.answer("/rest/v1/rpc/chat_files", 200, "[]");
    let c = common::signed_in(&fake).await;
    c.set_min_build(Some(&a_minimum_above_this_build()));
    assert!(c.read_only());

    let refused = c
        .rpc::<serde_json::Value>("task_op", serde_json::json!({}))
        .await
        .unwrap_err();
    match &refused {
        Error::ReadOnly => assert_eq!(refused.to_string(), READ_ONLY_MESSAGE),
        other => panic!("{other:?}"),
    }
    assert!(c
        .from("tasks")
        .insert(serde_json::json!({"id": "t"}))
        .await
        .is_err());
    assert_eq!(
        fake.count("/rest/v1/rpc/task_op"),
        0,
        "a refused write never leaves the app"
    );
    assert_eq!(fake.count("/rest/v1/tasks"), 0);

    let rows: Vec<serde_json::Value> = c.from("tasks").select("id").fetch().await.unwrap();
    assert!(rows.is_empty(), "reads pass");
    let _: Vec<serde_json::Value> = c
        .rpc("chat_files", serde_json::json!({}))
        .await
        .expect("a read RPC passes");
}

#[tokio::test]
async fn an_unreadable_minimum_holds_nobody_back() {
    assert!(!is_below_minimum("1.8.3", Some("garbage")));
    assert!(!is_below_minimum("dev", Some("2.0.0")));
    assert!(!is_below_minimum("1.8.3", None));
    assert!(is_below_minimum("1.8.3", Some("1.9.0")));
    assert!(!is_below_minimum("v1.8.3-beta.1", Some("1.8.3")));
    let fake = Fake::start().await;
    fake.answer("/rest/v1/rpc/task_op", 200, "{}");
    let c = common::signed_in(&fake).await;
    c.set_min_build(Some("not a version"));
    assert!(!c.read_only());
    let _: serde_json::Value = c
        .rpc("task_op", serde_json::json!({}))
        .await
        .expect("the write goes through");
}
