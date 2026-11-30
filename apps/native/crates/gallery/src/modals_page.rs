//! Modal layer (NF-14): Dialog, AlertDialog (default and destructive), Sheet from four sides,
//! a dialog over a dialog, and a menu inside a dialog.

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, Window};
use moduo_ui::primitives::{
    dropdown, open_alert, open_dialog, open_sheet, AlertDialog, Button, ButtonVariant, Dialog,
    Eyebrow, MenuItem, MenuModel, Sheet, SheetSide,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct ModalsPage;

fn block(title: &'static str, body: impl IntoElement, cx: &App) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap(theme::px(cx, Token::PanelGap))
        .pb(theme::px(cx, Token::PanelInset))
        .child(Eyebrow::new(title))
        .child(body)
}

fn nested(window: &mut Window, cx: &mut App) {
    open_dialog(
        window,
        cx,
        Dialog::new("g-dlg-2")
            .title("A dialog over a dialog")
            .description("Esc closes this one only; focus goes back to the button that opened it."),
    );
}

fn rename(window: &mut Window, cx: &mut App) {
    open_dialog(
        window,
        cx,
        Dialog::new("g-dlg")
            .title("Rename project")
            .description(
                "Tab stays inside. Esc, the close button or a press on the scrim closes it.",
            )
            .content(|handle, _, cx| {
                let done = handle.clone();
                div()
                    .flex()
                    .gap(theme::px(cx, Token::PanelGap))
                    .justify_end()
                    .child(dropdown(
                        "g-dlg-menu",
                        Button::new("g-dlg-menu-btn", "More").variant(ButtonVariant::Outline),
                        |_, _| {
                            MenuModel::new(vec![
                                MenuItem::action("g-dlg-dup", "Duplicate"),
                                MenuItem::action("g-dlg-move", "Move to…"),
                            ])
                        },
                    ))
                    .child(
                        Button::new("g-dlg-nested", "Open another")
                            .variant(ButtonVariant::Outline)
                            .on_click(nested),
                    )
                    .child(
                        Button::new("g-dlg-save", "Save")
                            .on_click(move |window, cx| done.close(window, cx)),
                    )
                    .into_any_element()
            }),
    );
}

impl Page for ModalsPage {
    fn name(&self) -> &'static str {
        "Modals"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        let mut sheets = div().flex().gap(theme::px(cx, Token::PanelGap));
        for (name, side) in [
            ("Top", SheetSide::Top),
            ("Right", SheetSide::Right),
            ("Bottom", SheetSide::Bottom),
            ("Left", SheetSide::Left),
        ] {
            sheets = sheets.child(
                Button::new(SharedString::from(format!("g-sheet-{name}")), name)
                    .variant(ButtonVariant::Outline)
                    .on_click(move |window, cx| {
                        open_sheet(
                            window,
                            cx,
                            Sheet::new(format!("g-sheet-{name}-panel"), side)
                                .title(format!("{name} sheet"))
                                .description(
                                    "Slides in from its side; under reduced motion it only fades.",
                                )
                                .content(|_, _, _| div().child("Body").into_any_element()),
                        );
                    }),
            );
        }
        div()
            .flex()
            .flex_col()
            .child(block(
                "Dialog (scrim, focus trap, Esc, outside press, a menu inside)",
                div().flex().gap(theme::px(cx, Token::PanelGap)).child(
                    Button::new("g-open-dlg", "Rename…")
                        .variant(ButtonVariant::Outline)
                        .on_click(rename),
                ),
                cx,
            ))
            .child(block(
                "AlertDialog (an outside press does not close it)",
                div()
                    .flex()
                    .gap(theme::px(cx, Token::PanelGap))
                    .child(
                        Button::new("g-open-alert", "Archive…")
                            .variant(ButtonVariant::Outline)
                            .on_click(|window, cx| {
                                open_alert(
                                    window,
                                    cx,
                                    AlertDialog::new("g-alert")
                                        .title("Archive the project?")
                                        .description("You can restore it from Archive.")
                                        .action("Archive"),
                                );
                            }),
                    )
                    .child(
                        Button::new("g-open-destroy", "Delete…")
                            .variant(ButtonVariant::Destructive)
                            .on_click(|window, cx| {
                                open_alert(
                                    window,
                                    cx,
                                    AlertDialog::new("g-destroy")
                                        .title("Delete 3 tasks?")
                                        .description("This cannot be undone.")
                                        .action("Delete")
                                        .destructive(),
                                );
                            }),
                    ),
                cx,
            ))
            .child(block("Sheet (four sides)", sheets, cx))
            .into_any_element()
    }
}
