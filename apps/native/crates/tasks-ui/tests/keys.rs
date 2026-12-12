//! The key meaning tables (`keys.rs`): every Tasks shortcut the GPUI registry bound
//! (`moduo_app::hotkeys`, NF-28), read from Rune key events. The traps: the narrowest scope wins
//! (the Timeline's t and d, the Board's ⌥⇧←/→), a text field fires only `in_inputs` bindings
//! (⌘N), and modified keys aren't the List's unless listed.

use moduo_tasks_ui::keys::{
    binding, key_action, KeyScope, TaskKey, BINDINGS, BOARD_SCOPES, LIST_SCOPES, PAGE_SCOPES,
    TIMELINE_SCOPES,
};
use moduo_ui::rune::{Chord, Key, KeyEvent, Mods};

fn text(c: &str) -> KeyEvent {
    KeyEvent {
        key: Key::Text(c.into()),
        mods: Mods::default(),
    }
}

fn key(k: Key, mods: Mods) -> KeyEvent {
    KeyEvent { key: k, mods }
}

#[test]
fn every_chord_parses_and_every_id_is_unique() {
    let mut ids = std::collections::HashSet::new();
    for b in BINDINGS {
        assert!(ids.insert(b.id), "duplicate id {}", b.id);
        for k in b.keys {
            assert!(Chord::parse(k).is_ok(), "{} does not parse ({})", k, b.id);
        }
    }
}

#[test]
fn the_list_moves_on_arrows_and_jk() {
    assert_eq!(
        key_action(LIST_SCOPES, &text("j"), false),
        Some(TaskKey::CursorNext)
    );
    assert_eq!(
        key_action(LIST_SCOPES, &text("k"), false),
        Some(TaskKey::CursorPrev)
    );
    let none = Mods::default();
    assert_eq!(
        key_action(LIST_SCOPES, &key(Key::Down, none), false),
        Some(TaskKey::CursorNext)
    );
    assert_eq!(
        key_action(LIST_SCOPES, &key(Key::Up, none), false),
        Some(TaskKey::CursorPrev)
    );
    assert_eq!(
        key_action(LIST_SCOPES, &key(Key::Escape, none), false),
        Some(TaskKey::ClearCursor)
    );
    assert_eq!(
        key_action(LIST_SCOPES, &key(Key::Enter, none), false),
        Some(TaskKey::OpenTask)
    );
    assert_eq!(
        key_action(LIST_SCOPES, &text("x"), false),
        Some(TaskKey::ToggleDone)
    );
    assert_eq!(
        key_action(LIST_SCOPES, &text("e"), false),
        Some(TaskKey::EditTitle)
    );
}

#[test]
fn a_text_field_keeps_its_keys_but_new_task() {
    assert_eq!(key_action(LIST_SCOPES, &text("j"), true), None);
    let cmd = Mods {
        cmd: true,
        ..Mods::default()
    };
    assert_eq!(
        key_action(LIST_SCOPES, &key(Key::Command('n'), cmd), true),
        Some(TaskKey::NewTask)
    );
}

#[test]
fn the_narrowest_scope_wins() {
    // d sets the due date in the List, the date in the Timeline.
    assert_eq!(
        key_action(LIST_SCOPES, &text("d"), false),
        Some(TaskKey::OpenDue)
    );
    assert_eq!(
        key_action(TIMELINE_SCOPES, &text("d"), false),
        Some(TaskKey::TimelineDate)
    );
    // ⌥⇧→ is a week later in Upcoming, the next column on the Board.
    let m = Mods {
        alt: true,
        shift: true,
        ..Mods::default()
    };
    assert_eq!(
        key_action(LIST_SCOPES, &key(Key::Right, m), false),
        Some(TaskKey::WeekLater)
    );
    assert_eq!(
        key_action(BOARD_SCOPES, &key(Key::Right, m), false),
        Some(TaskKey::MoveRight)
    );
    // The full page walks with j and k and closes on Esc.
    assert_eq!(
        key_action(PAGE_SCOPES, &text("j"), false),
        Some(TaskKey::PageNext)
    );
    assert_eq!(
        key_action(PAGE_SCOPES, &key(Key::Escape, Mods::default()), false),
        Some(TaskKey::ClosePage)
    );
}

#[test]
fn the_registry_ids_keep_their_labels() {
    let b = binding("tasks.toggle_queue").unwrap();
    assert_eq!(
        (b.scope, b.label),
        (KeyScope::Tasks, "Add to or remove from Focus")
    );
    assert_eq!(
        binding("timeline.fit").unwrap().action,
        TaskKey::TimelineFit
    );
}
