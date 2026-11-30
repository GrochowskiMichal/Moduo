//! Tasks' welcome, mounted (`use-tasks-welcome.ts`, NT-55): decided once per person after their
//! synced preferences and the workspace's tasks are read (`welcome_decision`); shown or skipped,
//! `tasksOnboarding.welcomeSeenAt` is stamped at once, so it never comes back by itself on any
//! device. The role answer is saved as the web app's (`role`, `roleAt`).
//!
//! The traps: deciding needs no window but showing does, so the frame marks it pending and the
//! centre opens the dialog on its next draw. And the preferences are ready only once the sign-in's
//! reconcile has finished (`SyncedPrefs::ready`): before it, a new device's copy says "never seen",
//! and the stamp would outdate the account's copy. The frame checks again when they change.

use moduo_contracts::vocab::TasksRole;
use moduo_tasks_core::onboarding::{marks_seen, welcome_decision, WelcomeDecision, WelcomeGate};
use moduo_tasks_ui::welcome::{TasksWelcomeDialog, WelcomeIntent};
use moduo_ui::gpui::{prelude::*, App, Context, Entity, WeakEntity, Window};
use moduo_ui::primitives::{open_dialog, Dialog, ModalHandle};
use serde_json::{json, Map, Value};

use crate::prefs_domain::SyncedPrefs;
use crate::tasks_frame::TasksFrame;

#[derive(Default)]
pub struct WelcomeState {
    decided_for: Option<String>,
    pending: bool,
    handle: Option<ModalHandle>,
    dialog: Option<Entity<TasksWelcomeDialog>>,
}

impl WelcomeState {
    pub fn dialog(&self) -> Option<&Entity<TasksWelcomeDialog>> {
        self.dialog.as_ref()
    }
}

fn onboarding(cx: &App) -> Value {
    SyncedPrefs::value(cx)
        .get("tasksOnboarding")
        .cloned()
        .unwrap_or(Value::Null)
}

fn stamped(v: &Value, key: &str) -> bool {
    v.get(key)
        .and_then(Value::as_str)
        .is_some_and(|s| !s.is_empty())
}

/// `patchOnboarding`: the keys given, over what's there.
fn patch(cx: &mut App, fields: Value) {
    SyncedPrefs::update(cx, move |v| {
        let Some(root) = v.as_object_mut() else {
            return;
        };
        let slot = root
            .entry("tasksOnboarding")
            .or_insert_with(|| Value::Object(Map::new()));
        if !slot.is_object() {
            *slot = Value::Object(Map::new());
        }
        if let (Some(o), Value::Object(f)) = (slot.as_object_mut(), fields) {
            o.extend(f);
        }
    });
}

fn now() -> String {
    jiff::Timestamp::now().to_string()
}

/// On every snapshot: decide once per person.
pub(crate) fn check(f: &mut TasksFrame, cx: &mut Context<TasksFrame>) {
    let user = f.user().to_string();
    if f.opener.welcome.decided_for.as_deref() == Some(user.as_str()) {
        return;
    }
    let snap = f.snapshot();
    let gate = WelcomeGate {
        prefs_ready: SyncedPrefs::ready(cx),
        tasks_ready: snap.loaded && !snap.from_cache && snap.rest_loaded,
        welcome_seen: stamped(&onboarding(cx), "welcomeSeenAt"),
        has_own_tasks: snap.tasks.iter().any(|t| t.creator_id == user),
    };
    let decision = welcome_decision(gate);
    if decision == WelcomeDecision::Wait {
        return;
    }
    f.opener.welcome.decided_for = Some(user);
    if marks_seen(decision) {
        // Shown once, so seen the moment it shows.
        patch(cx, json!({ "welcomeSeenAt": now() }));
    }
    if decision == WelcomeDecision::Show {
        f.opener.welcome.pending = true;
        cx.notify();
    }
}

/// From the centre's draw: open the dialog when it is due.
pub(crate) fn show_pending(frame: &Entity<TasksFrame>, window: &mut Window, cx: &mut App) {
    if !frame.read(cx).opener.welcome.pending {
        return;
    }
    frame.update(cx, |f, _| f.opener.welcome.pending = false);
    let frame = frame.downgrade();
    window.defer(cx, move |w, cx| open(&frame, w, cx));
}

fn open(frame: &WeakEntity<TasksFrame>, window: &mut Window, cx: &mut App) {
    let Some(f) = frame.upgrade() else { return };
    let answered = stamped(&onboarding(cx), "roleAt");
    let weak = frame.clone();
    let dialog = cx.new(|_| {
        let mut d = TasksWelcomeDialog::new(answered);
        d.on_intent(move |i, w, cx| intent(&weak, i, w, cx));
        d
    });
    let view = dialog.clone();
    let handle = open_dialog(
        window,
        cx,
        Dialog::new("tasks-welcome-dialog")
            .close_button(false)
            .content(move |_, _, _| view.clone().into_any_element()),
    );
    f.update(cx, |f, _| {
        f.opener.welcome.handle = Some(handle);
        f.opener.welcome.dialog = Some(dialog);
    });
}

fn intent(
    frame: &WeakEntity<TasksFrame>,
    intent: WelcomeIntent,
    window: &mut Window,
    cx: &mut App,
) {
    match intent {
        WelcomeIntent::ChooseRole(role) => {
            let role: Option<TasksRole> = role;
            let role = serde_json::to_value(role).unwrap_or(Value::Null);
            patch(cx, json!({ "role": role, "roleAt": now() }));
        }
        WelcomeIntent::Close => {
            let Some(f) = frame.upgrade() else { return };
            let handle = f.update(cx, |f, _| {
                f.opener.welcome.dialog = None;
                f.opener.welcome.handle.take()
            });
            if let Some(h) = handle {
                h.close(window, cx);
            }
        }
    }
}
