//! NF-25: the query builder writes the URLs supabase-js writes (captured from `@supabase/postgrest-js`
//! on 2026-11-28), and rpc posts its arguments.

mod common;

use moduo_supabase::testing::Fake;
use moduo_supabase::{pgrst_quoted, Client, Order};

fn offline() -> Client {
    Client::detached("http://x", "k")
}

#[test]
fn select_eq_in_or_order_limit_build_the_same_url_as_supabase_js() {
    let c = offline();
    assert_eq!(
        c.from("tasks").select("id,title").eq("project_id", "p-1").in_("id", &["a", "b c"]).order("created_at", Order::Desc).limit(10).url(),
        "http://x/rest/v1/tasks?select=id%2Ctitle&project_id=eq.p-1&id=in.%28a%2Cb+c%29&order=created_at.desc&limit=10"
    );
    let at = pgrst_quoted("2026-11-28T10:00:00+00:00");
    assert_eq!(
        c.from("tasks")
            .select("*")
            .or(&format!("updated_at.gt.{at},and(updated_at.eq.{at},id.gt.t-9)"))
            .order("updated_at", Order::Asc)
            .order("id", Order::Asc)
            .limit(1000)
            .url(),
        "http://x/rest/v1/tasks?select=*&or=%28updated_at.gt.%222026-11-28T10%3A00%3A00%2B00%3A00%22%2Cand%28updated_at.eq.%222026-11-28T10%3A00%3A00%2B00%3A00%22%2Cid.gt.t-9%29%29&order=updated_at.asc%2Cid.asc&limit=1000"
    );
    assert_eq!(
        c.from("tasks")
            .select("id")
            .is_null("deleted_at")
            .neq("status", "done")
            .url(),
        "http://x/rest/v1/tasks?select=id&deleted_at=is.null&status=neq.done"
    );
    assert_eq!(pgrst_quoted(r#"a"b\c"#), r#""a\"b\\c""#);
}

#[tokio::test]
async fn rpc_posts_its_arguments() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/rpc/task_op", 200, r#"{"ok":true}"#);
    let c = common::signed_in(&fake).await;
    let out: serde_json::Value = c
        .rpc(
            "task_op",
            serde_json::json!({"p_id": "t-1", "p_patch": {"title": "A"}}),
        )
        .await
        .unwrap();
    assert_eq!(out["ok"], true);
    let seen = fake.last("/rest/v1/rpc/task_op").unwrap();
    assert_eq!(seen.method, "POST");
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&seen.body).unwrap(),
        serde_json::json!({"p_id": "t-1", "p_patch": {"title": "A"}})
    );
    assert_eq!(seen.apikey.as_deref(), Some("pub-key"));
    assert_eq!(
        seen.authorization.as_deref(),
        Some("Bearer at-1"),
        "as the signed-in person"
    );
}
