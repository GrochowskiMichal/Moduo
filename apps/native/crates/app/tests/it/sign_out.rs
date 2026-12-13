//! NF-31 (AC13): Log out navigates first, then ends the session, removes the Keychain entry and
//! forgets the remembered workspaces; it warns first when changes wait to sync. A forced sign-out
//! keeps what waits; a deleted account signs out on the first profile read; it all works offline.

use crate::support;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use moduo_app::session::{self, AccountCheck, DeviceData, DeviceDataRegistry, Session};
use moduo_app::window::AppState;
use moduo_app::workspaces::WorkspaceStore;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;

type Log = Arc<Mutex<Vec<String>>>;

/// A device store that records what it was asked, with `waiting` changes queued.
struct Copy {
    log: Log,
    waiting: usize,
}

impl DeviceData for Copy {
    fn waiting(&self, _user: &str) -> usize {
        self.waiting
    }
    fn wipe(&self, user: &str, keep_waiting: bool) {
        self.log
            .lock()
            .unwrap()
            .push(format!("wipe:{user}:keep={keep_waiting}"));
    }
}

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("moduo-signout-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// A signed-in person with a remembered workspace and a device copy holding `waiting` writes.
async fn session_at(url: &str, name: &str, waiting: usize) -> (Session, Arc<MemoryStore>, Log) {
    let keychain = Arc::new(MemoryStore::default());
    keychain
        .save(&AuthSession {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: Some("ola@example.com".into()),
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        url,
        "k",
        keychain.clone(),
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    let store = Arc::new(WorkspaceStore::new(dir(name)));
    store.select("u-1", "w1").unwrap();
    let log: Log = Arc::default();
    let data = DeviceDataRegistry::default();
    data.register(Arc::new(Copy {
        log: log.clone(),
        waiting,
    }));
    let s = Session {
        client: Client::new(url, "k", auth.clone()),
        auth,
        store,
        data,
        user_id: "u-1".into(),
    };
    (s, keychain, log)
}

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .unwrap()
}

#[test]
fn navigates_first_then_clears() {
    rt().block_on(async {
        let fake = Fake::start().await;
        fake.answer("/auth/v1/logout", 204, "");
        let (s, keychain, log) = session_at(&fake.url, "order", 0).await;
        let order = log.clone();
        session::log_out(&s, move || order.lock().unwrap().push("navigate".into())).await;
        let log = log.lock().unwrap().clone();
        assert_eq!(
            log.first().map(String::as_str),
            Some("navigate"),
            "the sign-in screen comes first"
        );
        assert!(
            log.contains(&"wipe:u-1:keep=true".to_string()),
            "waiting writes stay for the next sign-in"
        );
        assert!(
            keychain.load().unwrap().is_none(),
            "the Keychain entry is gone"
        );
        assert!(s.auth.session().is_none());
        assert_eq!(
            s.store.selected("u-1"),
            None,
            "the remembered workspaces are forgotten"
        );
    });
}

#[test]
fn log_out_works_offline() {
    rt().block_on(async {
        // Nothing listens here: every request fails at once.
        let (s, keychain, log) = session_at("http://127.0.0.1:9", "offline", 0).await;
        let order = log.clone();
        session::log_out(&s, move || order.lock().unwrap().push("navigate".into())).await;
        assert_eq!(
            log.lock().unwrap().first().map(String::as_str),
            Some("navigate")
        );
        assert!(keychain.load().unwrap().is_none());
        assert_eq!(s.store.selected("u-1"), None);
    });
}

#[test]
fn a_forced_sign_out_keeps_waiting_writes() {
    rt().block_on(async {
        let (s, _, log) = session_at("http://127.0.0.1:9", "forced", 3).await;
        let order = log.clone();
        session::forced_sign_out(&s, move || order.lock().unwrap().push("navigate".into()));
        let log = log.lock().unwrap().clone();
        assert_eq!(log, ["navigate", "wipe:u-1:keep=true"]);
        assert_eq!(s.data.waiting("u-1"), 3, "what waits is still there");
        assert_eq!(s.store.selected("u-1"), None);
    });
}

#[test]
fn a_deleted_account_signs_out_on_the_first_profile_read() {
    rt().block_on(async {
        let fake = Fake::start().await;
        fake.answer(
            "/rest/v1/profiles",
            406,
            r#"{"code":"PGRST116","details":"The result contains 0 rows","message":"JSON object requested, multiple (or no) rows returned"}"#,
        );
        fake.answer("/auth/v1/logout", 204, "");
        let (s, keychain, _) = session_at(&fake.url, "deleted", 0).await;
        assert_eq!(session::check_account(&s).await, AccountCheck::Gone);
        assert!(keychain.load().unwrap().is_none(), "a deleted account is signed out");

        // An outage proves nothing: the person stays signed in.
        let (s2, keychain2, _) = session_at("http://127.0.0.1:9", "deleted-offline", 0).await;
        assert_eq!(session::check_account(&s2).await, AccountCheck::Unknown);
        assert!(keychain2.load().unwrap().is_some());
    });
}

#[test]
fn log_out_warns_when_writes_wait() {
    let log: Log = Arc::default();
    let mut state = AppState::bare();
    state.data.register(Arc::new(Copy {
        log: log.clone(),
        waiting: 1,
    }));
    let app = moduo_app::scenes::SCENES
        .iter()
        .find(|(name, _)| *name == "app")
        .unwrap()
        .1;
    app(&mut state);
    let mut rt = support::mount_state(state);
    support::click(&mut rt, "avatar-menu");
    support::click(&mut rt, "log-out");
    for _ in 0..10 {
        support::step(&mut rt);
    }
    assert!(
        rt.elements()
            .iter()
            .any(|e| e.text.as_deref() == Some("1 change hasn't synced yet.")),
        "the warning names what waits"
    );
    assert!(support::shown(&rt, "logout-warning-action"));
    assert!(
        rt.state.signed.is_some(),
        "nothing happens before the answer"
    );
    support::click(&mut rt, "logout-warning-action");
    for _ in 0..10 {
        support::step(&mut rt);
    }
    assert!(rt.state.signed.is_none(), "signed out: the sign-in screen");
    for _ in 0..100 {
        if !log.lock().unwrap().is_empty() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    assert_eq!(*log.lock().unwrap(), ["wipe:u-1:keep=true"]);
}
