//! NF-25 (validator follow-up): the read-only gate reads the normalised path, function names are
//! plain identifiers, values and columns are written as supabase-js writes them, and only "0 rows"
//! is NotFound.

mod common;

use moduo_supabase::testing::{a_minimum_above_this_build, Fake};
use moduo_supabase::{is_write, Client, Error, READ_RPCS};

#[test]
fn the_read_rpcs_are_the_web_apps() {
    assert!(!READ_RPCS.contains(&"now"), "only names min-build.ts lists");
    assert!(is_write("POST", "/rest/v1/rpc/task_op"));
    assert!(!is_write("POST", "/rest/v1/rpc/chat_files"));
}

#[tokio::test]
async fn a_function_name_cannot_reach_another_path() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/rpc/task_op", 200, "{}");
    let c = common::signed_in(&fake).await;
    c.set_min_build(Some(&a_minimum_above_this_build()));
    assert!(
        c.read_only(),
        "read-only, so only the name check stands between these names and task_op"
    );
    for name in [
        "chat_files/../task_op",
        "chat_files/%2e%2e/task_op",
        "task op",
        "",
    ] {
        let err = c
            .rpc::<serde_json::Value>(name, serde_json::json!({}))
            .await
            .unwrap_err();
        assert!(
            matches!(err, Error::Refused { status: 0, .. }),
            "{name:?}: {err:?}"
        );
    }
    assert_eq!(
        fake.count("/rest/v1/rpc/task_op"),
        0,
        "nothing reached the write"
    );
}

#[test]
fn values_and_columns_are_written_as_supabase_js_writes_them() {
    let c = Client::detached("http://x", "k");
    // postgrest-js 2.x: .select("id, title").in("tag", ["a,b", "c"])
    assert_eq!(
        c.from("tasks")
            .select("id, title")
            .in_("tag", &["a,b", "c"])
            .url(),
        "http://x/rest/v1/tasks?select=id%2Ctitle&tag=in.%28%22a%2Cb%22%2Cc%29"
    );
}

#[tokio::test]
async fn several_rows_for_single_is_a_refusal_not_not_found() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tasks", 406, r#"{"code":"PGRST116","details":"The result contains 2 rows","message":"JSON object requested, multiple (or no) rows returned"}"#);
    let c = common::signed_in(&fake).await;
    let err = c
        .from("tasks")
        .select("id")
        .single::<serde_json::Value>()
        .await
        .unwrap_err();
    assert!(matches!(err, Error::Refused { status: 406, .. }), "{err:?}");
    fake.answer("/rest/v1/tasks", 502, "<html>Bad gateway</html>");
    let err = c
        .from("tasks")
        .select("id")
        .fetch::<serde_json::Value>()
        .await
        .unwrap_err();
    assert_eq!(err.to_string(), "The server answered 502.");
    fake.answer("/rest/v1/tasks", 200, r#"{"not":"a list"}"#);
    let err = c
        .from("tasks")
        .select("id")
        .fetch::<serde_json::Value>()
        .await
        .unwrap_err();
    assert!(matches!(err, Error::Decode(_)), "{err:?}");
}
