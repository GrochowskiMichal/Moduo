//! Toasts (NF-15): default, success and error, with a description, an action, undo, and a
//! toast over a dialog (a press on it does not close the dialog).

use moduo_ui::primitives::{Button, ButtonVariant, Dialog, Overlays, Toast, ToastKind};
use moduo_ui::rune::El;

use crate::parts::{block, line};
use crate::Gallery;

#[derive(Default)]
pub struct State {
    pub dialog: bool,
}

/// One of each kind, shown.
pub fn scene_shown(s: &mut Gallery) {
    s.show("toasts");
    s.toasts.show(Toast::new("Settings saved"));
    s.toasts
        .show(Toast::new("Project archived").description("You can restore it from Archive."));
    s.toasts
        .show(Toast::new("Invite sent").kind(ToastKind::Success));
    s.toasts.show(
        Toast::new("Couldn't save the task")
            .kind(ToastKind::Error)
            .description("The server said: permission denied."),
    );
}

fn button(key: &str, label: &str, f: impl Fn(&mut Gallery) + 'static) -> El {
    Button::new(label)
        .key(key)
        .variant(ButtonVariant::Outline)
        .on_press(f)
        .build()
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    if s.toast_page.dialog {
        Dialog::new("g-t-dlg")
            .title("Edit task")
            .description("The toast below stays live: pressing it does not close this.")
            .on_close(|s: &mut Gallery| s.toast_page.dialog = false)
            .build(overlays);
    }
    let buttons = line()
        .child(button("g-t-default", "Default", |s| {
            s.toasts.show(Toast::new("Settings saved"));
        }))
        .child(button("g-t-desc", "With description", |s| {
            s.toasts.show(
                Toast::new("Project archived").description("You can restore it from Archive."),
            );
        }))
        .child(button("g-t-success", "Success", |s| {
            s.toasts
                .show(Toast::new("Invite sent").kind(ToastKind::Success));
        }))
        .child(button("g-t-error", "Error", |s| {
            s.toasts.show(
                Toast::new("Couldn't save the task")
                    .kind(ToastKind::Error)
                    .description("The server said: permission denied."),
            );
        }))
        .child(button("g-t-action", "With action", |s| {
            s.toasts.show(
                Toast::new("Moved to Later").action("Open", |s: &mut Gallery| {
                    s.toasts.show(Toast::new("Opened Later"));
                }),
            );
        }))
        .child(button("g-t-undo", "Undo", |s| {
            s.toasts.undo("Task deleted", |s: &mut Gallery| {
                s.toasts.show(Toast::new("Task restored"));
            });
        }))
        .child(button("g-t-dialog", "Over a dialog", |s| {
            s.toast_page.dialog = true;
            s.toasts.undo("Label removed", |_: &mut Gallery| {});
        }));
    block("Toasts (bottom right; hover holds them)", buttons)
}
