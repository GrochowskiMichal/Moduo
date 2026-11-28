#![allow(dead_code)]

use std::sync::Arc;
use std::time::Duration;

use moduo_app::signin::SignIn;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, Context, Entity, TestAppContext, Window};

struct Harness {
    signin: Entity<SignIn>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.signin.clone())
    }
}

pub fn store_with_session() -> Arc<MemoryStore> {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 1_900_000_010,
            user: User {
                id: "u-1".into(),
                email: Some("ola@example.com".into()),
            },
        })
        .unwrap();
    store
}

/// The app's tokio runtime, once.
fn io(cx: &mut TestAppContext) {
    cx.executor().allow_parking();
    if !cx.update(|cx| cx.has_global::<moduo_app::runtime::Io>()) {
        cx.update(moduo_app::runtime::init);
    }
}

/// The fake Supabase, started on the app's tokio runtime.
pub async fn fake(cx: &mut TestAppContext) -> Fake {
    io(cx);
    cx.update(|cx| moduo_app::runtime::spawn_io(cx, Fake::start()))
        .await
}

pub fn mount(cx: &mut TestAppContext, url: &str, store: Arc<MemoryStore>) -> AnyWindowHandle {
    io(cx);
    cx.update(moduo_ui::init);
    let auth = Arc::new(Auth::new(
        url,
        "pub-key",
        store,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    let window = cx.add_window(move |window, cx| {
        let signin = cx.new(|cx| SignIn::new(auth, window, cx));
        Harness { signin }
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    window.into()
}

pub fn act(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    f: impl FnOnce(&mut Window, &mut gpui::App),
) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

pub fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
}

pub fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|s| s.label().map(|l| l.to_string()))
    })
    .unwrap()
}

/// Waits for real work on tokio (the fake server) to land, up to two seconds.
pub fn until(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    what: &str,
    f: impl Fn(&mut TestAppContext, AnyWindowHandle) -> bool,
) {
    for _ in 0..400 {
        cx.run_until_parked();
        if f(cx, h) {
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    panic!("timed out waiting for {what}");
}

pub fn type_in(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str, text: &'static str) {
    act(cx, h, move |w, cx| w.click(id, cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, move |w, cx| w.input(text, cx));
}
