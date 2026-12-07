//! Agent sign-in on the local stack: with a password login set, a launch with nothing kept signs
//! in by password; a kept session still wins; a refused password leaves the person signed out.

mod common;

use std::sync::Arc;

use common::{session_json, Fake};
use moduo_auth::{Auth, AuthEvent, FixedClock, MemoryStore, SessionStore};

const PASSWORD: &str = "/auth/v1/token?grant_type=password";

#[tokio::test]
async fn restore_signs_in_by_password_when_nothing_is_kept() {
    let fake = Fake::start().await;
    fake.answer_with(PASSWORD, 200, &session_json("at-p", "rt-p", 2_000_000_000));
    let store = Arc::new(MemoryStore::default());
    let auth = Auth::new(
        &fake.url,
        "pub-key",
        store.clone(),
        Arc::new(FixedClock::at(1_900_000_000)),
    )
    .with_password_login("agent@moduo.local", "localagent");
    let mut events = auth.subscribe();

    let s = auth.restore().await.expect("the password signs in");
    assert_eq!(s.access_token, "at-p");
    let seen = fake.seen.lock().unwrap().last().cloned().unwrap();
    assert_eq!(seen.path, PASSWORD);
    assert!(
        seen.body.contains("\"email\":\"agent@moduo.local\"")
            && seen.body.contains("\"password\":\"localagent\"")
    );
    assert!(matches!(
        events.recv().await.unwrap(),
        AuthEvent::Restored(_)
    ));
    assert_eq!(
        store.load().unwrap().map(|s| s.access_token).as_deref(),
        Some("at-p")
    );
}

#[tokio::test]
async fn refused_password_leaves_signed_out() {
    let fake = Fake::start().await;
    fake.answer_with(
        PASSWORD,
        400,
        r#"{"error_code":"invalid_credentials","msg":"Invalid login credentials"}"#,
    );
    let auth = Auth::new(
        &fake.url,
        "pub-key",
        Arc::new(MemoryStore::default()),
        Arc::new(FixedClock::at(1_900_000_000)),
    )
    .with_password_login("agent@moduo.local", "wrong");
    assert!(auth.restore().await.is_none());
    assert!(auth.session().is_none());
}

#[tokio::test]
async fn without_a_password_login_restore_never_calls_it() {
    let fake = Fake::start().await;
    let auth = Auth::new(
        &fake.url,
        "pub-key",
        Arc::new(MemoryStore::default()),
        Arc::new(FixedClock::at(1_900_000_000)),
    );
    assert!(auth.restore().await.is_none());
    assert!(fake.seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_kept_session_wins_over_the_password_login() {
    let fake = Fake::start().await;
    let store = Arc::new(MemoryStore::default());
    let clock = Arc::new(FixedClock::at(1_900_000_000));
    let seed = Auth::new(&fake.url, "pub-key", store.clone(), clock.clone());
    fake.answer_with(
        "/auth/v1/verify",
        200,
        &session_json("at-k", "rt-k", 2_000_000_000),
    );
    seed.verify("ola@example.com", "1", None).await.unwrap();
    let before = fake.seen.lock().unwrap().len();

    let auth = Auth::new(&fake.url, "pub-key", store, clock)
        .with_password_login("agent@moduo.local", "localagent");
    assert_eq!(auth.restore().await.unwrap().access_token, "at-k");
    assert!(fake.seen.lock().unwrap()[before..]
        .iter()
        .all(|s| !s.path.contains("grant_type=password")));
}
