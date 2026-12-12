//! The window under test: `AppState` in a headless Rune runtime against a fake Supabase.
#![allow(dead_code)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use moduo_app::runtime::Io;
use moduo_app::window::{self, AppState};
use moduo_auth::{MemoryStore, Session, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_ui::rune::{Env, Key, KeyEvent, Mods, Runtime};

pub type Rt = Runtime<AppState>;

pub const SESSION: &str = r#"{"access_token":"at-1","refresh_token":"rt-1","expires_at":2000000000,"user":{"id":"u-1","email":"ola@example.com","email_confirmed_at":"2026-01-01T00:00:00Z"}}"#;

/// A data folder of its own, empty.
pub fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("moduo-app-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

pub fn store_with_session() -> Arc<MemoryStore> {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: Some("ola@example.com".into()),
            },
        })
        .unwrap();
    store
}

/// The fake Supabase, on a tokio runtime the test keeps alive.
pub fn fake() -> (Io, Fake) {
    let io = Io::new();
    let fake = io.block_on(Fake::start());
    (io, fake)
}

/// The window, against `url`, first frame drawn.
pub fn mount(url: &str, store: Arc<dyn SessionStore>, data: &str) -> Rt {
    let state = AppState::for_test(url, store, &dir(data));
    mount_state(state)
}

pub fn mount_state(state: AppState) -> Rt {
    let mut rt = Runtime::new(state, window::view, (1280.0, 840.0), Env::new(true, 2.0));
    rt.poll = Some(window::poll);
    rt.on_key = Some(window::on_key);
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    rt
}

pub fn step(rt: &mut Rt) {
    rt.frame(1.0 / 60.0);
}

pub fn shown(rt: &Rt, key: &str) -> bool {
    rt.elements()
        .iter()
        .any(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

pub fn label(rt: &Rt, key: &str) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .and_then(|e| e.label.or(e.text))
}

/// Waits for real work on tokio (the fake server) to land, up to three seconds.
pub fn until(rt: &mut Rt, what: &str, f: impl Fn(&Rt) -> bool) {
    for _ in 0..600 {
        step(rt);
        if f(rt) {
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    panic!("timed out waiting for {what}");
}

pub fn click(rt: &mut Rt, key: &str) {
    rt.click(key);
    step(rt);
}

pub fn press(rt: &mut Rt, key: Key, mods: Mods) {
    rt.key(KeyEvent { key, mods });
    step(rt);
}

/// ⌘ on macOS, Ctrl elsewhere, plus `extra`.
pub fn cmd(extra: Mods) -> Mods {
    Mods {
        cmd: true,
        logo: cfg!(target_os = "macos"),
        ctrl: !cfg!(target_os = "macos"),
        ..extra
    }
}

pub fn enter(rt: &mut Rt) {
    press(rt, Key::Enter, Mods::default());
}

/// Clicks a field, selects all and types `text` (arriving whole, as a paste does).
pub fn type_in(rt: &mut Rt, key: &str, text: &str) {
    click(rt, key);
    press(rt, Key::Command('a'), cmd(Mods::default()));
    press(rt, Key::Text(text.into()), Mods::default());
}

/// A workspace where this person has `tasks` access to Tasks (everything else: edit).
pub fn ws(
    id: &str,
    name: &str,
    tasks: moduo_app::workspaces::Access,
) -> moduo_app::workspaces::Workspace {
    use moduo_app::workspaces::{Access, Module};
    let mut access: std::collections::HashMap<Module, Access> =
        Module::ALL.into_iter().map(|m| (m, Access::Edit)).collect();
    access.insert(Module::Tasks, tasks);
    moduo_app::workspaces::Workspace {
        id: id.into(),
        name: name.into(),
        role: "owner".into(),
        access,
    }
}

/// A window signed in as u-1 with the chrome open on `list` (the first selected), nothing behind
/// it on the network.
pub fn signed_in(list: Vec<moduo_app::workspaces::Workspace>, size: (f32, f32)) -> Rt {
    use moduo_app::chrome::{Chrome, Person};
    use moduo_app::gate::{Gate, Stage};
    use moduo_app::window::{offline_conn, Signed};
    let mut state = AppState::bare();
    state.started = true;
    let person = Person {
        id: "u-1".into(),
        name: Some("Ola Nowak".into()),
        email: Some("ola@example.com".into()),
    };
    let selected = list.first().cloned();
    let chrome = Chrome::new(
        moduo_app::workspaces::WorkspaceState { list, selected },
        person.clone(),
        None,
        false,
    );
    let conn = offline_conn();
    let session = Arc::new(moduo_app::session::Session {
        auth: conn.auth.clone(),
        client: conn.client.clone(),
        store: conn.store.clone(),
        data: state.data.clone(),
        user_id: "u-1".into(),
    });
    state.signed = Some(Box::new(Signed::scene(
        session,
        Gate::idle(person, Stage::Ready(Box::new(chrome))),
    )));
    let mut rt = Runtime::new(state, window::view, size, Env::new(true, 2.0));
    rt.poll = Some(window::poll);
    rt.on_key = Some(window::on_key);
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    step(&mut rt);
    rt
}

pub fn rect(rt: &Rt, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .unwrap_or_else(|| panic!("{key} is drawn"))
        .rect
}

pub fn chord(rt: &mut Rt, c: char, shift: bool) {
    press(
        rt,
        Key::Command(c),
        cmd(Mods {
            shift,
            ..Mods::default()
        }),
    );
}
