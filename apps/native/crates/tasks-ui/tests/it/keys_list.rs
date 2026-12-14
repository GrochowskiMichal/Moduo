//! NT-15/NT-17/NT-21 contract: the List's keys (AC8, AC17 their part). React: `list-keys.ts`
//! (`listKeyAction`: ↓ j next, ↑ k prev, Esc; `isRowControl` and portaled surfaces ignored), its
//! handler in `task-list-view.tsx` :1264, `row-keys.ts`.
//!
//! The traps: the cursor has one owner (`TasksUi::plan`): the List reports a gesture and reads
//! what the owner hands back. The keys are the registry's `Tasks` scope minus text fields; a menu
//! or a field the List hosts keeps its own keys.
//!
//! Waiting for drawing: the cursor's row drawn selected and scrolled into view (here: the scroll
//! target), a hosted menu keeping its own keys, the title field taking focus and the field typed
//! into, a row button keeping Space and Enter, and the double press that edits.

use crate::list_support;

use list_support::*;
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::intent::ListIntent;
use moduo_tasks_ui::keys::{key_action, TaskKey, LIST_SCOPES};
use moduo_tasks_ui::list::{Picker, TITLE_EDIT_KEY};
use moduo_tasks_ui::TasksIntent;
use moduo_ui::rune::{Key, KeyEvent, Mods};

fn twenty() -> moduo_tasks_ui::TasksUi {
    ui((0..20).map(task).collect(), "b1")
}

fn list_intents(t: &mut moduo_tasks_ui::TasksUi) -> Vec<ListIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::List(l) => Some(l),
            _ => None,
        })
        .collect()
}

#[test]
fn down_j_up_k_move_the_list_scrolls_to_the_cursor() {
    let mut t = ui((0..200).map(task).collect(), "b1");
    click(&mut t, "t0");
    assert_eq!(t.cursor(), Some("t0"), "a click puts the cursor there");
    for (key, want) in [
        (TaskKey::CursorNext, "t1"),
        (TaskKey::CursorNext, "t2"),
        (TaskKey::CursorPrev, "t1"),
        (TaskKey::CursorPrev, "t0"),
        (TaskKey::CursorPrev, "t0"),
    ] {
        t.key(key);
        assert_eq!(t.cursor(), Some(want));
    }
    for _ in 0..90 {
        t.key(TaskKey::CursorNext);
    }
    assert_eq!(t.cursor(), Some("t90"));
    assert_eq!(
        t.list.scroll_target().map(|(id, _)| id),
        Some("t90"),
        "the list scrolls to the cursor's row"
    );
    assert!(t.key(TaskKey::ClearCursor));
    assert_eq!(t.cursor(), None, "Esc clears the cursor");
    assert!(
        !t.key(TaskKey::ClearCursor),
        "with nothing to clear, Esc belongs to a wider scope"
    );
}

#[test]
fn a_key_from_a_field_is_ignored() {
    let ev = |key: Key| KeyEvent {
        key,
        mods: Mods::default(),
    };
    let keys = [
        ev(Key::Down),
        ev(Key::Text("j".into())),
        ev(Key::Up),
        ev(Key::Text("k".into())),
        ev(Key::Escape),
    ];
    for k in &keys {
        assert_eq!(key_action(LIST_SCOPES, k, true), None, "{k:?} from a field");
    }
    assert_eq!(
        key_action(LIST_SCOPES, &keys[1], false),
        Some(TaskKey::CursorNext),
        "the same key on the list moves"
    );
}

#[test]
fn space_and_x_toggle_done() {
    let mut t = twenty();
    click(&mut t, "t2");
    t.take_intents();
    t.key(TaskKey::ToggleDone);
    t.key(TaskKey::ToggleDone);
    assert_eq!(
        list_intents(&mut t),
        vec![
            ListIntent::ToggleDone("t2".into()),
            ListIntent::ToggleDone("t2".into())
        ]
    );
    t.key(TaskKey::ClearCursor);
    t.key(TaskKey::ToggleDone);
    assert!(list_intents(&mut t).is_empty(), "no cursor, no write");
}

#[test]
fn e_edits_in_place_enter_saves_esc_restores() {
    let mut t = twenty();
    click(&mut t, "t4");
    t.take_focus();
    t.key(TaskKey::EditTitle);
    assert_eq!(t.list.editing_id(), Some("t4"));
    assert_eq!(
        t.take_focus().as_deref(),
        Some(TITLE_EDIT_KEY),
        "the field takes focus"
    );
    type_title(&mut t, " renamed");
    list(&mut t, |l, ctx, out| l.finish_edit(true, true, ctx, out));
    assert_eq!(
        list_intents(&mut t),
        vec![ListIntent::Rename {
            id: "t4".into(),
            title: "Task number 4 renamed".into()
        }],
        "Enter saves"
    );
    assert_eq!(t.list.editing_id(), None, "the field closes");

    t.key(TaskKey::EditTitle);
    type_title(&mut t, " again");
    list(&mut t, |l, ctx, out| l.finish_edit(false, true, ctx, out));
    assert!(list_intents(&mut t).is_empty(), "Esc writes nothing");
    assert_eq!(t.cursor(), Some("t4"), "Esc in the field keeps the cursor");
    t.key(TaskKey::CursorNext);
    assert_eq!(t.cursor(), Some("t5"), "the list has its keys back");
}

#[test]
fn cmd_backspace_deletes_and_undo_restores() {
    let mut t = twenty();
    click(&mut t, "t6");
    t.take_intents();
    t.key(TaskKey::DeleteTask);
    assert_eq!(list_intents(&mut t), vec![ListIntent::Delete("t6".into())]);
    // The store applies it: the row goes; Undo (the command's toast) brings it back.
    let without: Vec<_> = (0..20).filter(|i| *i != 6).map(task).collect();
    t.set_snapshot(std::sync::Arc::new(snapshot(without)));
    assert!(!rows(&t).contains(&"t6".to_string()), "the row goes");
    t.set_snapshot(std::sync::Arc::new(snapshot((0..20).map(task).collect())));
    assert!(
        rows(&t).contains(&"t6".to_string()),
        "Undo brings the row back"
    );
    cursor(&mut t, "t6");
    t.key(TaskKey::DeleteTask);
    assert_eq!(list_intents(&mut t).len(), 1, "⌘⌦ deletes too");
}

#[test]
fn without_edit_rights_the_keys_write_nothing() {
    let mut t = twenty();
    t.set_can_edit(false);
    click(&mut t, "t1");
    t.take_intents();
    for k in [TaskKey::ToggleDone, TaskKey::EditTitle, TaskKey::DeleteTask] {
        t.key(k);
    }
    assert!(list_intents(&mut t).is_empty());
    assert_eq!(t.list.editing_id(), None);
}

#[test]
fn clicking_another_row_ends_the_edit() {
    let mut t = twenty();
    click(&mut t, "t4");
    t.key(TaskKey::EditTitle);
    click(&mut t, "t8");
    assert_eq!(t.list.editing_id(), None, "no editor left open");
    assert!(
        list_intents(&mut t).is_empty(),
        "an unchanged title writes nothing"
    );
    t.key(TaskKey::EditTitle);
    type_title(&mut t, "  ");
    list(&mut t, |l, ctx, out| l.finish_edit(true, true, ctx, out));
    assert!(
        list_intents(&mut t).is_empty(),
        "trailing spaces only: unchanged after trim"
    );
    t.key(TaskKey::CursorNext);
    assert_eq!(t.cursor(), Some("t9"), "Enter hands the keys back");
}

#[test]
fn shift_s_and_b_open_their_pickers_on_the_cursor_row() {
    let mut t = twenty();
    click(&mut t, "t3");
    t.take_intents();
    t.key(TaskKey::OpenStatus);
    assert_eq!(t.list.picker(), Some((Picker::Status, "t3")));
    let menu = t.list.picker_choices(&t.ctx).expect("the status menu");
    run_choice(&mut t, &menu, "status-done");
    assert_eq!(t.list.picker(), None, "a pick closes it");
    t.key(TaskKey::OpenProject);
    assert_eq!(t.list.picker(), Some((Picker::Project, "t3")));
    let menu = t.list.picker_choices(&t.ctx).expect("the project menu");
    run_choice(&mut t, &menu, "project-b1");
    assert_eq!(
        t.take_intents(),
        vec![
            TasksIntent::Edit(TaskEdit::Status {
                id: "t3".into(),
                target: StatusTarget::Category(TaskStatusCategory::Done),
            }),
            TasksIntent::Edit(TaskEdit::Patch {
                id: "t3".into(),
                change: TaskChange {
                    bucket_id: Some("b1".into()),
                    ..Default::default()
                },
            }),
        ]
    );
}
