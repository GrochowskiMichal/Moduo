//! NT-14 review: a deleted account stops the Tasks stores before the device is cleared, so a store
//! still running can't write the copy back after the wipe. An account that exists stops nothing.
//!
//! The trap: the account-gone path wiped the device while the stores kept running.

use std::sync::{Arc, Mutex};

use moduo_app::session::{self, AccountCheck, DeviceData, DeviceDataRegistry, Session};
use moduo_app::workspaces::WorkspaceStore;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;

type Log = Arc<Mutex<Vec<String>>>;

struct Copy(Log);

impl DeviceData for Copy {
    fn waiting(&self, _user: &str) -> usize {
        0
    }
    fn wipe(&self, user: &str, _keep_waiting: bool) {
        self.0.lock().unwrap().push(format!("wipe:{user}"));
    }
}

async fn session_at(url: &str, name: &str) -> (Session, Log) {
    let keychain = Arc::new(MemoryStore::default());
    keychain
        .save(&AuthSession {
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
        url,
        "k",
        keychain,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    let dir = std::env::temp_dir().join(format!("moduo-gone-stops-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let log: Log = Arc::default();
    let data = DeviceDataRegistry::default();
    data.register(Arc::new(Copy(log.clone())));
    let s = Session {
        client: Client::new(url, "k", auth.clone()),
        auth,
        store: Arc::new(WorkspaceStore::new(dir)),
        data,
        user_id: "u-1".into(),
    };
    (s, log)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_deleted_account_stops_the_stores_before_the_wipe() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/profiles",
        406,
        r#"{"code":"PGRST116","details":"The result contains 0 rows","message":"JSON object requested, multiple (or no) rows returned"}"#,
    );
    let (s, log) = session_at(&fake.url, "gone").await;
    let order = log.clone();
    let check = session::check_account_with(&s, move || async move {
        // The stores' thread takes its time: the wipe still waits for it.
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        order.lock().unwrap().push("stopped".into());
    })
    .await;
    assert_eq!(check, AccountCheck::Gone);
    assert_eq!(*log.lock().unwrap(), ["stopped", "wipe:u-1"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_account_that_exists_stops_nothing() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/profiles",
        200,
        r#"{"id":"u-1","plan_tier":"free"}"#,
    );
    let (s, log) = session_at(&fake.url, "exists").await;
    let order = log.clone();
    let check = session::check_account_with(&s, move || async move {
        order.lock().unwrap().push("stopped".into());
    })
    .await;
    assert_eq!(check, AccountCheck::Exists);
    assert!(log.lock().unwrap().is_empty());
}
