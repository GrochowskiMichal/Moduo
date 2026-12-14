//! The shortcut registry: every binding labelled and shown; no two share a key in one scope; the
//! menu bar's keys stay out; fields swallow plain keys but not ⌘K; the narrowest scope wins.

use crate::support;

use std::collections::HashSet;

use moduo_app::hotkeys::{display, global, lookup, Action, Scope, BINDINGS};
use moduo_app::panels::BarAction;
use moduo_app::workspaces::Access;
use moduo_ui::rune::{Chord, Key, KeyEvent, Mods};
use support::*;

fn ev(spec: &str) -> KeyEvent {
    let chord = Chord::parse(spec).expect("a chord");
    let mut mods = Mods::default();
    let key = spec.rsplit('+').next().unwrap();
    for part in spec.split('+') {
        match part {
            "mod" => mods = cmd(mods),
            "shift" => mods.shift = true,
            "alt" => mods.alt = true,
            _ => {}
        }
    }
    let key = match key {
        "escape" => Key::Escape,
        k if mods.cmd || mods.ctrl => Key::Command(k.chars().next().unwrap()),
        k => Key::Text(k.into()),
    };
    let e = KeyEvent { key, mods };
    assert!(chord.matches(&e), "{spec} builds a matching event");
    e
}

#[test]
fn every_binding_has_a_label_and_a_display_string() {
    assert!(!BINDINGS.is_empty());
    for b in BINDINGS {
        assert!(!b.label.is_empty(), "{} has a label", b.id);
        assert!(!b.keys.is_empty(), "{} has a key", b.id);
        for k in b.keys {
            assert!(Chord::parse(k).is_ok(), "{} {k} parses", b.id);
            assert!(!display(k, true).is_empty(), "{} {k} shows on macOS", b.id);
            assert!(
                !display(k, false).is_empty(),
                "{} {k} shows elsewhere",
                b.id
            );
        }
    }
    assert_eq!(display("mod+shift+k", true), "⌘⇧K");
    assert_eq!(display("mod+shift+k", false), "Ctrl Shift K");
    assert_eq!(display("mod+,", true), "⌘,");
    assert_eq!(display("shift+/", true), "?");
    assert_eq!(display("alt+3", true), "⌥3");
    assert_eq!(display("alt+3", false), "Alt 3");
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
        "mod+h",
        "mod+m",
        "mod+q",
        "mod+w",
        "ctrl+mod+f",
        "cmd+h",
        "cmd+q",
    ] {
        assert!(
            BINDINGS.iter().all(|b| !b.keys.contains(&reserved)),
            "{reserved} belongs to the menu"
        );
    }
}

#[test]
fn fields_swallow_plain_keys_but_not_the_palette() {
    let k = ev("mod+k");
    assert_eq!(
        global(&k, true).map(|b| b.id),
        Some("palette"),
        "⌘K reaches you mid-typing"
    );
    assert_eq!(
        global(&ev("mod+1"), true).map(|b| b.id),
        None,
        "⌘1 does not, in a field"
    );
    assert_eq!(
        global(&ev("mod+1"), false).map(|b| b.action),
        Some(Action::Module(0))
    );
}

#[test]
fn the_narrowest_scope_wins() {
    let esc = ev("escape");
    assert_eq!(
        lookup(Scope::Panel, &esc, false).map(|b| b.id),
        Some("panel.back")
    );
    assert!(
        global(&esc, false).is_none(),
        "Escape is the panel's, never the window's"
    );
    assert_eq!(
        lookup(Scope::Panel, &ev("alt+3"), false).map(|b| b.action),
        Some(Action::PanelView(2))
    );
}

#[test]
fn window_shortcuts_reach_the_chrome() {
    // Each tool focuses a Tasks field, where ⌘K and ⌘N (not `in_inputs`) stay the field's: one
    // window per chord.
    for (c, shift, want) in [
        ('k', false, BarAction::Search),
        ('k', true, BarAction::Compose),
        ('n', false, BarAction::Create),
    ] {
        let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
        chord(&mut rt, c, shift);
        assert_eq!(rt.state.bar_requests, [want], "{c} shift={shift}");
    }
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    chord(&mut rt, 'k', true);
    {
        use moduo_tasks_ui::TasksHost as _;
        assert_eq!(
            rt.state.tasks().place(),
            "inbox",
            "⇧⌘K captures into the Inbox"
        );
    }
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    chord(&mut rt, '/', false);
    assert!(rt.state.ui.bell_open, "⌘/ opens the bell");
}
