//! NF-28 (AC12): shortcuts come from one registry. The narrowest scope wins, a handled key never
//! reaches a wider scope, and a key typed into a field is the field's unless the shortcut says it
//! works in fields.

use std::cell::Cell;
use std::collections::HashSet;
use std::rc::Rc;

use moduo_app::hotkeys::{self, display, Help, Palette, PanelBack, Scope, BINDINGS};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, AnyWindowHandle, Context, Entity, FocusHandle, KeyBinding,
    TestAppContext, Window,
};
use moduo_ui::primitives::TextField;

#[derive(Default)]
struct Counts {
    help: Cell<u32>,
    palette_global: Cell<u32>,
    palette_panel: Cell<u32>,
    back: Cell<u32>,
}

/// The app's root (the global scope) holding a panel (the panel scope) holding a text field.
struct Root {
    counts: Rc<Counts>,
    panel: FocusHandle,
    field: Entity<TextField>,
    panel_takes_palette: bool,
}

impl Render for Root {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let (c1, c2, c3, c4) = (
            self.counts.clone(),
            self.counts.clone(),
            self.counts.clone(),
            self.counts.clone(),
        );
        let takes = self.panel_takes_palette;
        div()
            .size_full()
            .key_context(Scope::Global.context())
            .on_action(move |_: &Help, _, _| c1.help.set(c1.help.get() + 1))
            .on_action(move |_: &Palette, _, _| c2.palette_global.set(c2.palette_global.get() + 1))
            .child(
                div()
                    .id("panel")
                    .key_context(Scope::Panel.context())
                    .track_focus(&self.panel)
                    .size_64()
                    .on_action(move |_: &PanelBack, _, _| c3.back.set(c3.back.get() + 1))
                    .on_action(move |_: &Palette, _, cx| {
                        if takes {
                            c4.palette_panel.set(c4.palette_panel.get() + 1);
                        } else {
                            cx.propagate();
                        }
                    })
                    .child(div().w_64().child(self.field.clone())),
            )
    }
}

fn mount(
    cx: &mut TestAppContext,
    panel_takes_palette: bool,
) -> (AnyWindowHandle, Rc<Counts>, Entity<Root>) {
    cx.update(moduo_ui::init);
    cx.update(hotkeys::init);
    let counts = Rc::new(Counts::default());
    let c = counts.clone();
    let window = cx.add_window(move |window, cx| Root {
        counts: c,
        panel: cx.focus_handle(),
        field: cx.new(|cx| TextField::single_line("field", window, cx)),
        panel_takes_palette,
    });
    let root = window.root(cx).unwrap();
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    (window.into(), counts, root)
}

fn focus_panel(cx: &mut TestAppContext, handle: AnyWindowHandle, root: &Entity<Root>) {
    let panel = cx.update(|cx| root.read(cx).panel.clone());
    cx.update_window(handle, |_, window, cx| panel.focus(window, cx))
        .unwrap();
    cx.run_until_parked();
}

#[gpui::test]
fn narrowest_scope_wins_fields_swallow_plain_keys(cx: &mut TestAppContext) {
    let (handle, counts, root) = mount(cx, false);
    // The same key in the global scope too: the panel's Escape must win it.
    cx.update(|cx| {
        cx.bind_keys([KeyBinding::new(
            "escape",
            Help,
            Some(Scope::Global.context()),
        )])
    });
    focus_panel(cx, handle, &root);
    cx.update_window(handle, |_, window, cx| window.press("escape", cx))
        .unwrap();
    assert_eq!(counts.back.get(), 1, "the panel's Escape fires");
    assert_eq!(counts.help.get(), 0, "the wider scope's Escape does not");

    // From the panel, ? reaches the global scope.
    cx.update_window(handle, |_, window, cx| window.press("shift-/", cx))
        .unwrap();
    assert_eq!(counts.help.get(), 1);

    // Typed into the field, ? is the field's.
    cx.update_window(handle, |_, window, cx| {
        window.click("field", cx);
        window.press("shift-/", cx);
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(
        counts.help.get(),
        1,
        "a plain shortcut does nothing inside a field"
    );
}

#[gpui::test]
fn a_shortcut_marked_for_fields_fires_inside_one(cx: &mut TestAppContext) {
    let (handle, counts, _) = mount(cx, false);
    cx.update_window(handle, |_, window, cx| {
        window.click("field", cx);
        window.press("cmd-k", cx);
    })
    .unwrap();
    cx.run_until_parked();
    assert_eq!(counts.palette_global.get(), 1, "⌘K reaches you mid-typing");
}

#[gpui::test]
fn a_handled_key_does_not_reach_a_wider_scope(cx: &mut TestAppContext) {
    let (handle, counts, root) = mount(cx, true);
    focus_panel(cx, handle, &root);
    cx.update_window(handle, |_, window, cx| window.press("cmd-k", cx))
        .unwrap();
    assert_eq!(counts.palette_panel.get(), 1);
    assert_eq!(counts.palette_global.get(), 0, "the panel handled it");
}

#[test]
fn every_binding_has_a_label_and_a_display_string() {
    assert!(!BINDINGS.is_empty());
    for b in BINDINGS {
        assert!(!b.label.is_empty(), "{} has a label", b.id);
        assert!(!b.keys.is_empty(), "{} has a key", b.id);
        for k in b.keys {
            assert!(!display(k, true).is_empty(), "{} {k} shows on macOS", b.id);
            assert!(
                !display(k, false).is_empty(),
                "{} {k} shows elsewhere",
                b.id
            );
        }
    }
    assert_eq!(display("secondary-shift-k", true), "⌘⇧K");
    assert_eq!(display("secondary-shift-k", false), "Ctrl Shift K");
    assert_eq!(display("secondary-,", true), "⌘,");
    assert_eq!(display("shift-/", true), "?");
    assert_eq!(display("alt-3", true), "⌥3");
    assert_eq!(display("alt-3", false), "Alt 3");
    assert_eq!(display("escape", true), "Esc");
}

#[test]
fn no_two_bindings_in_one_scope_share_a_key() {
    let mut seen = HashSet::new();
    let mut ids = HashSet::new();
    for b in BINDINGS {
        assert!(ids.insert(b.id), "{} is listed once", b.id);
        for k in b.keys {
            assert!(
                seen.insert((b.scope, *k)),
                "{k} is bound twice in {:?}",
                b.scope
            );
        }
    }
    // macOS keeps these for the menu bar (NF-29), never the registry.
    for reserved in [
        "cmd-h",
        "cmd-m",
        "cmd-q",
        "ctrl-cmd-f",
        "secondary-h",
        "secondary-m",
        "secondary-q",
    ] {
        assert!(
            BINDINGS.iter().all(|b| !b.keys.contains(&reserved)),
            "{reserved} belongs to the menu"
        );
    }
}
