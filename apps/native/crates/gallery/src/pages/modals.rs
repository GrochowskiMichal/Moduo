//! Modal layer (NF-14): Dialog, AlertDialog (default and destructive), Sheet from four sides,
//! a dialog over a dialog, and a menu inside a dialog.

use moduo_ui::primitives::{
    AlertDialog, Button, ButtonVariant, Dialog, DropdownMenu, MenuItem, MenuModel, MenuState,
    Overlays, Sheet, SheetSide, Toast,
};
use moduo_ui::rune::{col, row, El};
use moduo_ui::{theme, Token};

use crate::parts::{block, body, line};
use crate::Gallery;

#[derive(Default)]
pub struct State {
    pub rename: bool,
    pub second: bool,
    pub alert: bool,
    pub destroy: bool,
    pub sheet: Option<SheetSide>,
    pub menu: MenuState,
}

pub fn scene_dialog(s: &mut Gallery) {
    s.show("modals");
    s.modals.rename = true;
}

pub fn scene_alert(s: &mut Gallery) {
    s.show("modals");
    s.modals.destroy = true;
}

pub fn scene_sheet(s: &mut Gallery) {
    s.show("modals");
    s.modals.sheet = Some(SheetSide::Right);
}

fn open(key: &str, label: &str, variant: ButtonVariant, f: impl Fn(&mut Gallery) + 'static) -> El {
    Button::new(label)
        .key(key)
        .variant(variant)
        .on_press(f)
        .build()
}

fn rename(s: &Gallery, overlays: &mut Overlays) {
    let mut nested = Overlays::default();
    let menu = DropdownMenu::new(
        "g-dlg-menu",
        Button::new("More")
            .key("g-dlg-menu-btn")
            .variant(ButtonVariant::Outline)
            .build(),
        MenuModel::new(vec![
            MenuItem::action("g-dlg-dup", "Duplicate"),
            MenuItem::action("g-dlg-move", "Move to…"),
        ]),
        &s.modals.menu,
        |s: &mut Gallery| &mut s.modals.menu,
    )
    .build(&mut nested);
    let actions = row()
        .gap(theme::px(Token::PanelGap))
        .justify_end()
        .child(menu)
        .child(open(
            "g-dlg-nested",
            "Open another",
            ButtonVariant::Outline,
            |s| s.modals.second = true,
        ))
        .child(open("g-dlg-save", "Save", ButtonVariant::Default, |s| {
            s.modals.rename = false;
            s.toasts.show(Toast::new("Renamed"));
        }));
    Dialog::new("g-dlg")
        .title("Rename project")
        .description("Tab stays inside. Esc, the close button or a press on the scrim closes it.")
        .content(actions)
        .nested(nested)
        .on_close(|s: &mut Gallery| s.modals.rename = false)
        .build(overlays);
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let m = &s.modals;
    if m.rename {
        rename(s, overlays);
    }
    if m.second {
        Dialog::new("g-dlg-2")
            .title("A dialog over a dialog")
            .description("Esc closes this one only; focus goes back to the button that opened it.")
            .on_close(|s: &mut Gallery| s.modals.second = false)
            .build(overlays);
    }
    if m.alert {
        AlertDialog::new("g-alert")
            .title("Archive the project?")
            .description("You can restore it from Archive.")
            .action("Archive")
            .on_action(|s: &mut Gallery| {
                s.toasts.show(Toast::new("Archived"));
            })
            .on_close(|s: &mut Gallery| s.modals.alert = false)
            .build(overlays);
    }
    if m.destroy {
        AlertDialog::new("g-destroy")
            .title("Delete 3 tasks?")
            .description("This cannot be undone.")
            .action("Delete")
            .destructive()
            .on_close(|s: &mut Gallery| s.modals.destroy = false)
            .build(overlays);
    }
    if let Some(side) = m.sheet {
        Sheet::new(format!("g-sheet-{side:?}-panel"), side)
            .title(format!("{side:?} sheet"))
            .description("Slides in from its side; under reduced motion it only fades.")
            .content(body("Body"))
            .on_close(|s: &mut Gallery| s.modals.sheet = None)
            .build(overlays);
    }
    let mut sheets = line();
    for side in SheetSide::ALL {
        sheets = sheets.child(open(
            &format!("g-sheet-{side:?}"),
            &format!("{side:?}"),
            ButtonVariant::Outline,
            move |s| s.modals.sheet = Some(side),
        ));
    }
    col()
        .child(block(
            "Dialog (scrim, focus trap, Esc, outside press, a menu inside)",
            line().child(open(
                "g-open-dlg",
                "Rename…",
                ButtonVariant::Outline,
                |s| s.modals.rename = true,
            )),
        ))
        .child(block(
            "AlertDialog (an outside press does not close it)",
            line()
                .child(open(
                    "g-open-alert",
                    "Archive…",
                    ButtonVariant::Outline,
                    |s| s.modals.alert = true,
                ))
                .child(open(
                    "g-open-destroy",
                    "Delete…",
                    ButtonVariant::Destructive,
                    |s| s.modals.destroy = true,
                )),
        ))
        .child(block("Sheet (four sides)", sheets))
}
