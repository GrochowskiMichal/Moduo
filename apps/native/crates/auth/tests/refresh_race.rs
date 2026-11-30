//! NF-24 (validator follow-up): two callers inside the refresh window share one refresh, and a
//! sign-out while a refresh is in flight stays signed out.

mod common;

use std::sync::Arc;

use common::{session_json, Fake, REFRESH};
use moduo_auth::{Auth, AuthError, FixedClock, MemoryStore, Session, SessionStore, User};

fn fresh_store() -> Arc<MemoryStore> {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 1_900_003_600,
            user: User {
                id: "u-1".into(),
                email: None,
            },
        })
        .unwrap();
    store
}

#[tokio::test]
async fn two_callers_inside_the_window_share_one_refresh() {
    let fake = Fake::start().await;
    fake.answer_with(REFRESH, 200, &session_json("at-2", "rt-2", 1_900_010_000));
    let clock = Arc::new(FixedClock::at(1_900_000_000));
    let auth = Arc::new(Auth::new(&fake.url, "k", fresh_store(), clock.clone()));
    auth.restore().await.unwrap();
    assert_eq!(fake.calls(REFRESH), 0, "restored fresh");
    clock.set(1_900_003_590); // 10 s left
    let (a, b) = tokio::join!(auth.access_token(), auth.access_token());
    assert_eq!(
        (a.unwrap(), b.unwrap()),
        ("at-2".to_string(), "at-2".to_string())
    );
    assert_eq!(fake.calls(REFRESH), 1, "one refresh for both callers");
}

#[tokio::test]
async fn a_sign_out_during_a_refresh_stays_signed_out() {
    let fake = Fake::start().await;
    fake.answer_with(REFRESH, 200, &session_json("at-2", "rt-2", 1_900_010_000));
    fake.answer_with("/auth/v1/logout", 204, "");
    let clock = Arc::new(FixedClock::at(1_900_000_000));
    let store = fresh_store();
    let auth = Arc::new(Auth::new(&fake.url, "k", store.clone(), clock.clone()));
    auth.restore().await.unwrap();
    clock.set(1_900_003_590);
    let racer = auth.clone();
    let refresh = tokio::spawn(async move { racer.access_token().await });
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    auth.sign_out().await;
    let _ = refresh.await.unwrap();
    assert_eq!(
        store.load().unwrap(),
        None,
        "the late refresh did not save a session back"
    );
    assert!(auth.session().is_none());
    assert!(matches!(
        auth.access_token().await,
        Err(AuthError::SignedOut)
    ));
}

#[tokio::test]
async fn only_gotrues_dead_session_errors_sign_out() {
    let fake = Fake::start().await;
    fake.answer_with(REFRESH, 401, r#"{"message":"Invalid API key"}"#);
    let clock = Arc::new(FixedClock::at(1_900_003_590));
    let store = fresh_store();
    let auth = Auth::new(&fake.url, "k", store.clone(), clock);
    assert!(
        auth.restore().await.is_some(),
        "a wrong key is not a dead session"
    );
    assert!(store.load().unwrap().is_some(), "the session is kept");
}
