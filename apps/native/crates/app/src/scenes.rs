//! Named states for headless snapshots (`--snap out.png --scene <name>`). Each marks the window
//! started, so nothing reaches the network or the Keychain.

use std::collections::HashMap;
use std::sync::Arc;

use crate::chrome::{Chrome, Person};
use crate::gate::{Gate, Stage};
use crate::session::Session;
use crate::signin::{Screen, SignIn};
use crate::window::{offline_conn, AppState, Signed};
use crate::workspaces::{Access, Module, Workspace, WorkspaceState};

/// A named state change.
pub type Scene = (&'static str, fn(&mut AppState));

pub const SCENES: &[Scene] = &[
    ("signed-out", signed_out),
    ("code", code),
    ("loading", loading),
    ("onboarding", onboarding),
    ("app", app),
    ("tasks-welcome", tasks_welcome),
    ("update", update),
];

fn signed_out(s: &mut AppState) {
    s.started = true;
    s.signin = SignIn::idle(Screen::Email);
}

fn code(s: &mut AppState) {
    s.started = true;
    let mut signin = SignIn::idle(Screen::Code);
    signin.email.set_value("ola@example.com");
    s.signin = signin;
}

fn person() -> Person {
    Person {
        id: "u-1".into(),
        name: Some("Ola Nowak".into()),
        email: Some("ola@example.com".into()),
    }
}

fn signed(s: &mut AppState, gate: Gate) {
    s.started = true;
    let conn = offline_conn();
    let session = Arc::new(Session {
        auth: conn.auth.clone(),
        client: conn.client.clone(),
        store: conn.store.clone(),
        data: s.data.clone(),
        user_id: "u-1".into(),
    });
    s.signed = Some(Box::new(Signed::scene(session, gate)));
}

fn loading(s: &mut AppState) {
    signed(s, Gate::idle(person(), Stage::Loading));
}

fn onboarding(s: &mut AppState) {
    signed(s, Gate::idle(person(), Stage::Onboarding));
}

fn workspace() -> Workspace {
    Workspace {
        id: "ws-1".into(),
        name: "Acme workspace".into(),
        role: "owner".into(),
        access: HashMap::from(Module::ALL.map(|m| (m, Access::Admin))),
    }
}

fn chrome_gate() -> Gate {
    let ws = workspace();
    let state = WorkspaceState {
        list: vec![ws.clone()],
        selected: Some(ws),
    };
    let chrome = Chrome::new(state, person(), None, false);
    Gate::idle(person(), Stage::Ready(Box::new(chrome)))
}

fn app(s: &mut AppState) {
    signed(s, chrome_gate());
}

/// Tasks' first-visit modal over the module (AO-10).
fn tasks_welcome(s: &mut AppState) {
    use moduo_tasks_ui::dialogs::OpenDialog;
    use moduo_tasks_ui::{TasksHost as _, UiRequest};
    app(s);
    // Opened for this person already, so the first poll keeps the views (and the dialog).
    let user = s.user_id().map(str::to_string);
    if let Some(slot) = s
        .signed
        .as_mut()
        .and_then(|g| g.gate.chrome_mut())
        .and_then(|c| c.tasks.as_mut())
    {
        slot.opened_for = user;
    }
    let t = s.tasks();
    t.act(|t| t.out.request(UiRequest::OpenDialog(OpenDialog::Welcome)));
}

fn update(s: &mut AppState) {
    let mut gate = chrome_gate();
    gate.read_only_scene = true;
    gate.minimum = Some("1.0.0".into());
    signed(s, gate);
}
