//! NF-25: a network failure and a server refusal are different errors; PGRST116 is NotFound.

mod common;

use moduo_supabase::testing::Fake;
use moduo_supabase::Error;

#[derive(serde::Deserialize, Debug)]
struct Row {
    #[allow(dead_code)]
    id: String,
}

#[tokio::test]
async fn network_failure_and_server_refusal_are_different_errors() {
    let fake = Fake::start().await;
    let c = common::signed_in(&fake)
        .await
        .with_base("http://127.0.0.1:9");
    let lost = c
        .from("tasks")
        .select("id")
        .fetch::<Row>()
        .await
        .unwrap_err();
    assert!(matches!(lost, Error::Network), "{lost:?}");
    assert!(lost.is_network());

    let c = common::signed_in(&fake).await;
    fake.answer("/rest/v1/tasks", 409, r#"{"code":"23505","message":"duplicate key value violates unique constraint","details":null,"hint":null}"#);
    let refused = c
        .from("tasks")
        .insert(serde_json::json!({"id": "t-1"}))
        .await
        .unwrap_err();
    match &refused {
        Error::Refused {
            status,
            code,
            message,
            ..
        } => {
            assert_eq!(*status, 409);
            assert_eq!(code.as_deref(), Some("23505"));
            assert!(message.contains("duplicate key"));
        }
        other => panic!("{other:?}"),
    }
    assert!(!refused.is_network());
}

#[tokio::test]
async fn pgrst116_is_not_found() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/tasks", 406, r#"{"code":"PGRST116","details":"The result contains 0 rows","hint":null,"message":"JSON object requested, multiple (or no) rows returned"}"#);
    let c = common::signed_in(&fake).await;
    let err = c
        .from("tasks")
        .select("id")
        .eq("id", "nope")
        .single::<Row>()
        .await
        .unwrap_err();
    assert!(matches!(err, Error::NotFound), "{err:?}");
    let seen = fake.last("/rest/v1/tasks").unwrap();
    assert_eq!(
        seen.accept.as_deref(),
        Some("application/vnd.pgrst.object+json"),
        "single asks for one object"
    );
}
