#![allow(dead_code)]

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;

/// A client signed in as u-1 with token at-1, against the fake server.
pub async fn signed_in(fake: &Fake) -> Client {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "pub-key",
        store,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    Client::new(&fake.url, "pub-key", auth)
}
