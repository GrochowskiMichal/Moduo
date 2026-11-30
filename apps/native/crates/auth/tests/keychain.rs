//! NF-24: a locked or unreadable store reads as signed out; the real Keychain under the native
//! app's own service (run by hand: `cargo test -p moduo-auth -- --ignored`).

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, KeychainStore, LockedStore, Session, SessionStore, User};

#[tokio::test]
async fn a_locked_store_reads_as_signed_out() {
    let auth = Auth::new(
        "http://127.0.0.1:9",
        "k",
        Arc::new(LockedStore),
        Arc::new(FixedClock::at(0)),
    );
    assert!(
        auth.restore().await.is_none(),
        "a locked Keychain means signed out"
    );
}

#[test]
fn the_keychain_service_is_never_the_tauri_apps() {
    let store = KeychainStore::for_this_build();
    assert!(!moduo_config::identity::TAURI_KEYCHAIN_SERVICES.contains(&store.service()));
    assert_eq!(
        store.service(),
        moduo_config::identity::current().keychain_service
    );
}

#[test]
#[ignore = "touches the real login Keychain"]
fn the_real_keychain_round_trips() {
    let store = KeychainStore::new("com.moduo.native.test.auth");
    let s = Session {
        access_token: "a".into(),
        refresh_token: "r".into(),
        expires_at: 1,
        user: User {
            id: "u".into(),
            email: None,
        },
    };
    store.save(&s).unwrap();
    assert_eq!(store.load().unwrap(), Some(s));
    store.clear().unwrap();
    assert_eq!(store.load().unwrap(), None);
}
