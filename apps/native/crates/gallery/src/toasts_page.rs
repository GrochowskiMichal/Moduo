//! Toasts (NF-15): default, success and error, with a description, an action, and undo.

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Window};
use moduo_ui::primitives::{
    open_dialog, toast, undo_toast, Button, ButtonVariant, Dialog, Eyebrow, Toast, ToastKind,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct ToastsPage;

impl Page for ToastsPage {
    fn name(&self) -> &'static str {
        "Toasts"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let gap = theme::px(cx, Token::PanelGap);
        div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(Eyebrow::new("Toasts (bottom right; hover holds them)"))
            .child(
                div()
                    .flex()
                    .gap(gap)
                    .child(
                        Button::new("g-t-default", "Default")
                            .variant(ButtonVariant::Outline)
                            .on_click(|_, cx| {
                                toast(cx, Toast::new("Settings saved"));
                            }),
                    )
                    .child(
                        Button::new("g-t-desc", "With description")
                            .variant(ButtonVariant::Outline)
                            .on_click(|_, cx| {
                                toast(
                                    cx,
                                    Toast::new("Project archived")
                                        .description("You can restore it from Archive."),
                                );
                            }),
                    )
                    .child(
                        Button::new("g-t-success", "Success")
                            .variant(ButtonVariant::Outline)
                            .on_click(|_, cx| {
                                toast(cx, Toast::new("Invite sent").kind(ToastKind::Success));
                            }),
                    )
                    .child(
                        Button::new("g-t-error", "Error")
                            .variant(ButtonVariant::Outline)
                            .on_click(|_, cx| {
                                toast(
                                    cx,
                                    Toast::new("Couldn't save the task")
                                        .kind(ToastKind::Error)
                                        .description("The server said: permission denied."),
                                );
                            }),
                    )
                    .child(
                        Button::new("g-t-undo", "Undo")
                            .variant(ButtonVariant::Outline)
                            .on_click(|_, cx| {
                                undo_toast(cx, "Task deleted", |_, cx| {
                                    toast(cx, Toast::new("Task restored"));
                                });
                            }),
                    )
                    .child(
                        Button::new("g-t-dialog", "Over a dialog")
                            .variant(ButtonVariant::Outline)
                            .on_click(|window, cx| {
                                open_dialog(window, cx, Dialog::new("g-t-dlg").title("Edit task"));
                                undo_toast(cx, "Label removed", |_, _| {});
                            }),
                    ),
            )
            .into_any_element()
    }
}
