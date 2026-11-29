//! NF-31 review: ending a session on the device is immediate, so a sign-in screen built right after
//! (whose restore reads the Keychain) finds nobody, whatever the network does.

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};

#[tokio::test]
async fn a_restore_after_end_local_finds_nobody() {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at".into(),
            refresh_token: "rt".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        "http://127.0.0.1:9",
        "k",
        store.clone(),
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    assert!(auth.restore().await.is_some());
    let ended = auth.end_local();
    assert_eq!(ended.map(|s| s.user.id), Some("u-1".into()));
    assert!(
        store.load().unwrap().is_none(),
        "the Keychain entry is gone at once"
    );
    assert!(
        auth.restore().await.is_none(),
        "a sign-in screen built now sees nobody"
    );
}
