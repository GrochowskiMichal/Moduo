//! The seam between the Tasks views and the app's window state.
//!
//! A Rune handler receives the **window's** state type, which this crate doesn't know. So the
//! views are generic over `S: TasksHost`, and every handler they attach is lifted from one on
//! [`TasksUi`] with [`on`] (or [`on_tx`], [`on_key`] when it needs Rune's `Tx`). The lift does the
//! three things every Tasks handler must do, in order:
//!
//! 1. run the closure on `&mut TasksUi`;
//! 2. [`TasksUi::flush`]: apply cross-view requests (the cursor's owner settles and hands the
//!    cursor back to every surface, a pick re-resolves the place);
//! 3. hand the flushed intents to [`TasksHost::run`] (writes to the stores' thread, prefs, dialogs),
//!    and, where a `Tx` is at hand, move focus to the key a surface asked for.

use moduo_ui::rune::{KeyEvent, Tx};

use crate::intent::TasksIntent;
use crate::keys::{key_action, KeyScope};
use crate::ui::TasksUi;

/// What the app's window state provides to the Tasks views.
pub trait TasksHost: 'static {
    /// The Tasks slice of the window state.
    fn tasks(&mut self) -> &mut TasksUi;

    /// Runs what the views asked for: each intent to the stores' thread (with `can_edit`, the
    /// user and the workspace the app knows), a device file, a dialog or the OS. Answers come
    /// back later as `TasksUi::reply`. Called right after the handler that produced them.
    fn run(&mut self, intents: Vec<TasksIntent>);
}

fn finish<S: TasksHost>(s: &mut S) {
    let intents = {
        let t = s.tasks();
        t.flush();
        t.take_intents()
    };
    if !intents.is_empty() {
        s.run(intents);
    }
}

/// Lifts a handler on the Tasks state into one on the window's: `on_press(on::<S>(|t| ..))`.
pub fn on<S: TasksHost>(f: impl Fn(&mut TasksUi) + 'static) -> impl Fn(&mut S) + 'static {
    move |s: &mut S| {
        f(s.tasks());
        finish(s);
    }
}

/// As [`on`], for `on_press_tx` and the like: a focus request is applied with the `Tx`.
pub fn on_tx<S: TasksHost>(
    f: impl Fn(&mut TasksUi) + 'static,
) -> impl Fn(&mut S, &mut Tx) + 'static {
    move |s: &mut S, tx: &mut Tx| {
        f(s.tasks());
        finish(s);
        if let Some(key) = s.tasks().take_focus() {
            tx.focus(key, false);
        }
    }
}

/// A container's key handler: what the event means in `scopes` (narrowest first,
/// `keys::LIST_SCOPES`, …), routed through [`TasksUi::key`]. Returns whether it was handled, so
/// an unhandled key bubbles to the app (`.on_key(on_key::<S>(LIST_SCOPES))`).
pub fn on_key<S: TasksHost>(
    scopes: &'static [KeyScope],
) -> impl Fn(&mut S, &KeyEvent, &mut Tx) -> bool + 'static {
    move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
        let Some(action) = key_action(scopes, ev, false) else {
            return false;
        };
        let handled = s.tasks().key(action);
        finish(s);
        if let Some(key) = s.tasks().take_focus() {
            tx.focus(key, false);
        }
        handled
    }
}
