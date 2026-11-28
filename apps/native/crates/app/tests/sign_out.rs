//! NF-31 (AC13): Log out navigates first, then ends the session, removes the Keychain entry and
//! forgets the remembered workspaces; it warns first when changes wait to sync. A forced sign-out
//! keeps what waits; a deleted account signs out on the first profile read; it all works offline.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::{Arc, Mutex};

use moduo_app::chrome::{Chrome, ChromeEvent, Person};
use moduo_app::session::{self, AccountCheck, DeviceData, DeviceDataRegistry, Session};
use moduo_app::workspaces::{Access, Module, Workspace, WorkspaceState, WorkspaceStore};
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{self, div, prelude::*, Context, Entity, TestAppContext, Window};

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

fn ws(id: &str) -> Workspace {
    let mut access = HashMap::new();
    for m in Module::ALL {
        access.insert(m, Access::Edit);
    }
    Workspace {
        id: id.into(),
        name: "Alpha".into(),
        role: "owner".into(),
        access,
    }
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

struct Host {
    chrome: Entity<Chrome>,
    events: Rc<RefCell<Vec<String>>>,
    _sub: gpui::Subscription,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.chrome.clone())
    }
}

#[gpui::test]
fn log_out_warns_when_writes_wait(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    cx.update(moduo_app::hotkeys::init);
    let log: Log = Arc::default();
    let data = DeviceDataRegistry::default();
    data.register(Arc::new(Copy { log, waiting: 1 }));
    cx.update(|cx| cx.set_global(data));
    // Dialogs open in the window's root layer, as moduo_ui::open_window sets up.
    let slot: Rc<RefCell<Option<Entity<Host>>>> = Rc::default();
    let out = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let host = cx.new(|cx| {
            let chrome = cx.new(|cx| {
                Chrome::new(
                    WorkspaceState {
                        list: vec![ws("w1")],
                        selected: Some(ws("w1")),
                    },
                    Person {
                        id: "u-1".into(),
                        name: Some("Ola".into()),
                        email: None,
                    },
                    None,
                    window,
                    cx,
                )
            });
            let events = Rc::new(RefCell::new(Vec::new()));
            let e = events.clone();
            let _sub = cx.subscribe(&chrome, move |_, _, ev: &ChromeEvent, _| {
                if let ChromeEvent::LogOut = ev {
                    e.borrow_mut().push("logout".into());
                }
            });
            Host {
                chrome,
                events,
                _sub,
            }
        });
        *out.borrow_mut() = Some(host.clone());
        moduo_ui::Root::new(host, window, cx)
    });
    let host = slot.borrow().clone().unwrap();
    let any: gpui::AnyWindowHandle = window.into();
    cx.update_window(any, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    cx.update_window(any, |_, window, cx| window.click("avatar-menu", cx))
        .unwrap();
    cx.run_until_parked();
    cx.update_window(any, |_, window, cx| window.click("log-out", cx))
        .unwrap();
    cx.run_until_parked();
    cx.update_window(any, |_, window, _| {
        assert_eq!(
            window.find("logout-warning").label(),
            Some("1 change hasn't synced yet.")
        );
    })
    .unwrap();
    assert!(
        cx.update(|cx| host.read(cx).events.borrow().is_empty()),
        "nothing happens before the answer"
    );
    cx.update_window(any, |_, window, cx| {
        window.click("logout-warning-action", cx)
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        cx.update(|cx| host.read(cx).events.borrow().clone()),
        ["logout"]
    );
}
