//! NF-24: refresh before expiry and once after a 401, one refresh for two callers, a dead refresh
//! token signs out (forced), and offline is not a sign-out.

mod common;

use std::sync::Arc;

use common::{session_json, Fake, REFRESH};
use moduo_auth::{
    Auth, AuthError, AuthEvent, FixedClock, MemoryStore, Session, SessionStore, User,
};

fn stored(access: &str, expires_at: i64) -> Arc<MemoryStore> {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: access.into(),
            refresh_token: "rt-1".into(),
            expires_at,
            user: User {
                id: "u-1".into(),
                email: Some("ola@example.com".into()),
            },
        })
        .unwrap();
    store
}

#[tokio::test]
async fn refreshes_before_expiry_and_once_after_a_401() {
    let fake = Fake::start().await;
    fake.answer_with(REFRESH, 200, &session_json("at-2", "rt-2", 1_900_007_200));
    let clock = Arc::new(FixedClock::at(1_900_000_000));
    // Expires in 30 s: inside the 60 s window.
    let auth = Auth::new(&fake.url, "k", stored("at-1", 1_900_000_030), clock.clone());
    auth.restore().await.unwrap();
    assert_eq!(
        auth.access_token().await.unwrap(),
        "at-2",
        "a token about to expire is refreshed first"
    );
    assert!(fake
        .seen
        .lock()
        .unwrap()
        .iter()
        .any(|s| s.path == REFRESH && s.body.contains("rt-1")));
    assert_eq!(
        auth.access_token().await.unwrap(),
        "at-2",
        "and not again while fresh"
    );
    assert_eq!(fake.calls(REFRESH), 1);

    fake.answer_with(REFRESH, 200, &session_json("at-3", "rt-3", 1_900_007_200));
    assert_eq!(
        auth.after_unauthorized("at-2").await.unwrap(),
        "at-3",
        "a 401 refreshes once"
    );
    assert_eq!(
        auth.after_unauthorized("at-2").await.unwrap(),
        "at-3",
        "a stale 401 reuses the new token"
    );
    assert_eq!(fake.calls(REFRESH), 2);
}

#[tokio::test]
async fn two_callers_share_one_refresh() {
    let fake = Fake::start().await;
    fake.answer_with(REFRESH, 200, &session_json("at-2", "rt-2", 1_900_007_200));
    let auth = Arc::new(Auth::new(
        &fake.url,
        "k",
        stored("at-1", 1_900_000_010),
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    let (a, b) = tokio::join!(auth.access_token(), auth.access_token());
    assert_eq!(
        (a.unwrap(), b.unwrap()),
        ("at-2".to_string(), "at-2".to_string())
    );
    assert_eq!(fake.calls(REFRESH), 1, "one refresh for both");
}

#[tokio::test]
async fn a_dead_refresh_token_signs_out_and_keeps_the_outbox_hook_untouched() {
    let fake = Fake::start().await;
    fake.answer_with(REFRESH, 400, r#"{"code":400,"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token: Refresh Token Not Found"}"#);
    let store = stored("at-1", 1_900_000_010);
    let auth = Auth::new(
        &fake.url,
        "k",
        store.clone(),
        Arc::new(FixedClock::at(1_900_000_000)),
    );
    let mut events = auth.subscribe();
    let restored = auth.restore().await;
    assert!(restored.is_none(), "a dead session restores to signed out");
    match events.recv().await.unwrap() {
        AuthEvent::SignedOut { forced } => assert!(
            forced,
            "the server ended it: a forced sign-out, so device data waits (NF-31)"
        ),
        other => panic!("{other:?}"),
    }
    assert_eq!(
        store.load().unwrap(),
        None,
        "the dead session is gone from the store"
    );
    assert_eq!(
        fake.calls("/auth/v1/logout"),
        0,
        "a dead token is not sent back to log out"
    );
    assert!(matches!(
        auth.access_token().await,
        Err(AuthError::SignedOut)
    ));
}

#[tokio::test]
async fn offline_is_not_a_sign_out() {
    // Nothing listens here.
    let dead_url = "http://127.0.0.1:9";
    let store = stored("at-1", 1_900_000_010);
    let auth = Auth::new(
        dead_url,
        "k",
        store.clone(),
        Arc::new(FixedClock::at(1_900_000_000)),
    );
    let restored = auth.restore().await.expect("still signed in while offline");
    assert_eq!(restored.access_token, "at-1");
    assert!(
        matches!(auth.access_token().await, Err(AuthError::Offline)),
        "no fresh token, but not signed out"
    );
    assert!(store.load().unwrap().is_some(), "the session is kept");
}

#[tokio::test]
async fn sign_out_logs_out_and_forgets() {
    let fake = Fake::start().await;
    fake.answer_with("/auth/v1/logout", 204, "");
    let store = stored("at-1", 2_000_000_000);
    let auth = Auth::new(
        &fake.url,
        "k",
        store.clone(),
        Arc::new(FixedClock::at(1_900_000_000)),
    );
    auth.restore().await.unwrap();
    let mut events = auth.subscribe();
    auth.sign_out().await;
    assert!(matches!(
        events.recv().await.unwrap(),
        AuthEvent::SignedOut { forced: false }
    ));
    assert_eq!(store.load().unwrap(), None);
    let logout = fake
        .seen
        .lock()
        .unwrap()
        .iter()
        .find(|s| s.path == "/auth/v1/logout")
        .cloned()
        .unwrap();
    assert_eq!(logout.authorization.as_deref(), Some("Bearer at-1"));
}
