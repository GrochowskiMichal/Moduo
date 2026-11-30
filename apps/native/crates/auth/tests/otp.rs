//! NF-24: send a code, verify it, keep the session, restore it on the next launch.

mod common;

use std::sync::Arc;

use common::{session_json, Fake};
use moduo_auth::{Auth, AuthEvent, FixedClock, MemoryStore, SessionStore};

#[tokio::test]
async fn send_verify_store_restore() {
    let fake = Fake::start().await;
    fake.answer_with("/auth/v1/otp", 200, "{}");
    fake.answer_with(
        "/auth/v1/verify",
        200,
        &session_json("at-1", "rt-1", 2_000_000_000),
    );
    let store = Arc::new(MemoryStore::default());
    let clock = Arc::new(FixedClock::at(1_900_000_000));
    let auth = Auth::new(&fake.url, "pub-key", store.clone(), clock.clone());
    let mut events = auth.subscribe();

    auth.send_code("ola@example.com")
        .await
        .expect("the code is sent");
    let otp = fake.seen.lock().unwrap().last().cloned().unwrap();
    assert_eq!(otp.method, "POST");
    assert!(
        otp.body.contains("\"email\":\"ola@example.com\"")
            && otp.body.contains("\"create_user\":true"),
        "{}",
        otp.body
    );
    assert_eq!(
        otp.apikey.as_deref(),
        Some("pub-key"),
        "the publishable key rides every call"
    );

    let verified = auth
        .verify("ola@example.com", "123456", None)
        .await
        .expect("the code signs in");
    assert_eq!(verified.session.user.id, "u-1");
    assert!(!verified.is_new_user, "no send time, no new-user guess");
    assert!(fake
        .seen
        .lock()
        .unwrap()
        .last()
        .unwrap()
        .body
        .contains("\"type\":\"email\""));
    assert!(matches!(
        events.recv().await.unwrap(),
        AuthEvent::SignedIn(_)
    ));
    assert_eq!(
        store.load().unwrap().map(|s| s.access_token),
        Some("at-1".into()),
        "the session is kept"
    );

    // Next launch: a new Auth over the same store.
    let again = Auth::new(&fake.url, "pub-key", store.clone(), clock);
    let mut events = again.subscribe();
    let restored = again.restore().await.expect("restored");
    assert_eq!(restored.user.email.as_deref(), Some("ola@example.com"));
    assert!(matches!(
        events.recv().await.unwrap(),
        AuthEvent::Restored(_)
    ));
    assert_eq!(
        fake.calls(common::REFRESH),
        0,
        "a fresh session needs no refresh"
    );
}

#[tokio::test]
async fn a_new_user_is_one_first_confirmed_since_the_code_was_sent() {
    let fake = Fake::start().await;
    fake.answer_with(
        "/auth/v1/verify",
        200,
        &session_json("at-1", "rt-1", 2_000_000_000),
    );
    let auth = Auth::new(
        &fake.url,
        "k",
        Arc::new(MemoryStore::default()),
        Arc::new(FixedClock::at(1_900_000_000)),
    );
    // email_confirmed_at is 2026-11-28T10:00:00Z = 1_795_860_000.
    let fresh = auth
        .verify("ola@example.com", "1", Some(1_795_860_010))
        .await
        .unwrap();
    assert!(fresh.is_new_user, "confirmed within 30 s before the send");
    let old = auth
        .verify("ola@example.com", "1", Some(1_795_900_000))
        .await
        .unwrap();
    assert!(!old.is_new_user, "confirmed long before");
}
