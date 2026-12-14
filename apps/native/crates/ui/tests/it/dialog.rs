//! NF-14 modal layer: Dialog and AlertDialog on one layer with a scrim, a focus trap, layered Esc
//! and focus return.

use crate::overlay_support;

use moduo_ui::primitives::{
    root, AlertDialog, Button, Dialog, DropdownMenu, MenuItem, MenuModel, MenuState, Overlays,
};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime};
use overlay_support::*;

#[derive(Default)]
struct App {
    rename: bool,
    second: bool,
    alert: bool,
    dm: MenuState,
    picked: bool,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    if s.rename {
        let mut nested = Overlays::default();
        let menu = DropdownMenu::new(
            "dm",
            Button::new("More").key("dm-btn").build(),
            MenuModel::new(vec![
                MenuItem::action("dm-item", "Pick").on_select(|s: &mut App| s.picked = true)
            ]),
            &s.dm,
            |s: &mut App| &mut s.dm,
        )
        .build(&mut nested);
        let content = rune::row()
            .gap(8.0)
            .child(Button::new("One").key("d-a").build())
            .child(
                Button::new("Two")
                    .key("open-second")
                    .on_press(|s: &mut App| s.second = true)
                    .build(),
            )
            .child(menu);
        Dialog::new("rename")
            .title("Rename")
            .description("Give it a new name.")
            .content(content)
            .nested(nested)
            .on_close(|s: &mut App| s.rename = false)
            .build(&mut ov);
    }
    if s.second {
        Dialog::new("second")
            .title("Second")
            .content(Button::new("Inner").key("s-a").build())
            .on_close(|s: &mut App| s.second = false)
            .build(&mut ov);
    }
    if s.alert {
        AlertDialog::new("confirm")
            .title("Delete the task?")
            .description("This cannot be undone.")
            .action("Delete")
            .destructive()
            .on_close(|s: &mut App| s.alert = false)
            .build(&mut ov);
    }
    let body = rune::row()
        .gap(16.0)
        .child(
            Button::new("Rename")
                .key("open")
                .on_press(|s: &mut App| s.rename = true)
                .build(),
        )
        .child(
            Button::new("Delete")
                .key("open-alert")
                .on_press(|s: &mut App| s.alert = true)
                .build(),
        );
    root(rune::col().child(body), ov)
}

fn mount() -> Runtime<App> {
    let mut rt = Runtime::new(App::default(), view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

#[test]
fn tab_cycles_inside_esc_closes_the_top_one_only() {
    let mut rt = mount();
    click(&mut rt, "open");
    assert!(is_open(&rt, "rename"), "the dialog opens");
    for _ in 0..8 {
        key(&mut rt, Key::Tab);
        let f = focused_key(&rt);
        assert!(
            matches!(
                f.as_deref(),
                Some("d-a" | "open-second" | "dm-btn" | "rename-close")
            ),
            "Tab keeps focus inside the dialog: {f:?}"
        );
    }

    click(&mut rt, "open-second");
    assert!(is_open(&rt, "second"), "a dialog opens over a dialog");
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "second"), "Esc closes the top one");
    assert!(is_open(&rt, "rename"), "and only the top one");
    key(&mut rt, Key::Escape);
    assert!(!is_open(&rt, "rename"));
}

#[test]
fn focus_returns_to_the_opener() {
    let mut rt = mount();
    click(&mut rt, "open");
    click(&mut rt, "open-second");
    key(&mut rt, Key::Escape);
    assert!(
        focused(&rt, "open-second"),
        "closing the second gives focus back to what opened it"
    );
    click(&mut rt, "rename-close");
    assert!(!is_open(&rt, "rename"), "the close button closes");
    assert!(focused(&rt, "open"), "focus is back on the first opener");
}

#[test]
fn an_outside_press_closes_a_dialog_and_not_an_alert_dialog() {
    let mut rt = mount();
    click(&mut rt, "open");
    click_at(&mut rt, 1000.0, 680.0);
    assert!(
        !is_open(&rt, "rename"),
        "a press on the scrim closes a dialog"
    );

    click(&mut rt, "open-alert");
    click_at(&mut rt, 1000.0, 680.0);
    assert!(
        is_open(&rt, "confirm"),
        "an alert dialog stays: it needs an answer"
    );
    assert!(is_open(&rt, "confirm-action"));
    click(&mut rt, "confirm-cancel");
    assert!(!is_open(&rt, "confirm"), "Cancel answers it");
    assert!(focused(&rt, "open-alert"));
}

#[test]
fn a_popover_inside_a_dialog_opens_above_it() {
    let mut rt = mount();
    click(&mut rt, "open");
    click(&mut rt, "dm-btn");
    assert!(is_open(&rt, "dm-menu"));
    click(&mut rt, "dm-item");
    assert!(
        rt.state.picked,
        "the press reached the menu, above the dialog"
    );
    assert!(
        is_open(&rt, "rename"),
        "and did not count as outside the dialog"
    );
}
