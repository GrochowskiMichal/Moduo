//! NF-25: a 401 refreshes the token once and retries the request once.

mod common;

use moduo_supabase::testing::Fake;

#[tokio::test]
async fn one_refresh_and_one_retry_after_a_401() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/projects",
        401,
        r#"{"code":"PGRST301","message":"JWT expired"}"#,
    );
    fake.answer("/rest/v1/projects", 200, r#"[{"id":"p-1"}]"#);
    fake.answer(
        "/auth/v1/token",
        200,
        r#"{"access_token":"at-2","refresh_token":"rt-2","expires_at":2000000000,"user":{"id":"u-1","email":null}}"#,
    );
    let c = common::signed_in(&fake).await;
    let rows: Vec<serde_json::Value> = c.from("projects").select("id").fetch().await.unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(fake.count("/auth/v1/token"), 1, "one refresh");
    assert_eq!(fake.count("/rest/v1/projects"), 2, "one retry");
    assert_eq!(
        fake.last("/rest/v1/projects")
            .unwrap()
            .authorization
            .as_deref(),
        Some("Bearer at-2"),
        "with the new token"
    );

    // A second 401 in a row is not retried again.
    fake.answer("/rest/v1/projects", 401, r#"{"message":"JWT expired"}"#);
    fake.answer("/auth/v1/token", 200, r#"{"access_token":"at-3","refresh_token":"rt-3","expires_at":2000000000,"user":{"id":"u-1","email":null}}"#);
    let before = fake.count("/rest/v1/projects");
    let _ = c
        .from("projects")
        .select("id")
        .fetch::<serde_json::Value>()
        .await;
    assert_eq!(
        fake.count("/rest/v1/projects") - before,
        2,
        "the request and its one retry, no more"
    );
}
