//! The architecture's own contract (the crate doc): the cursor has one owner that settles after
//! every change of rows; a surface reports a gesture and draws what it is handed back; a handler
//! lifted with `on::<S>` flushes and hands its intents to the host in the same call.

use crate::list_support;

use std::sync::Arc;

use list_support::{snapshot, task, ui};
use moduo_tasks_ui::intent::ListIntent;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::{on, Centre, TasksHost, TasksIntent, TasksUi, UiRequest};

/// The app's window state, as far as Tasks sees it.
struct Window {
    tasks: TasksUi,
    ran: Vec<TasksIntent>,
}

impl TasksHost for Window {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.tasks
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

#[test]
fn the_backstop_selects_the_first_row_once_loaded() {
    let t = ui((1..=3).map(task).collect(), "b1");
    assert_eq!(t.place(), "b1");
    assert_eq!(t.centre(), Centre::List);
    assert_eq!(t.cursor(), Some("t1"));
    assert_eq!(
        t.ctx.cursor.as_deref(),
        Some("t1"),
        "every surface reads the owner's copy"
    );
}

#[test]
fn a_gesture_is_settled_by_the_owner_and_handed_back() {
    let mut t = ui((1..=3).map(task).collect(), "b1");
    assert!(t.key(TaskKey::CursorNext));
    assert_eq!(t.cursor(), Some("t2"));
    t.act(|t| t.out.cursor(Some("t3".into())));
    assert_eq!(t.cursor(), Some("t3"));
}

#[test]
fn a_row_that_goes_hands_the_cursor_to_its_neighbour() {
    let mut t = ui((1..=3).map(task).collect(), "b1");
    t.act(|t| t.out.cursor(Some("t2".into())));
    t.set_snapshot(Arc::new(snapshot(vec![task(1), task(3)])));
    assert_eq!(t.cursor(), Some("t3"));
}

#[test]
fn esc_clears_and_then_bubbles() {
    let mut t = ui((1..=2).map(task).collect(), "b1");
    assert!(t.key(TaskKey::ClearCursor));
    assert_eq!(t.cursor(), None);
    assert!(
        !t.key(TaskKey::ClearCursor),
        "nothing to clear: Esc belongs to a wider scope"
    );
}

#[test]
fn a_lifted_handler_hands_its_intents_to_the_host() {
    let mut w = Window {
        tasks: ui((1..=2).map(task).collect(), "b1"),
        ran: Vec::new(),
    };
    let press = on::<Window>(|t| {
        t.key(TaskKey::ToggleDone);
    });
    press(&mut w);
    assert_eq!(
        w.ran,
        vec![TasksIntent::List(ListIntent::ToggleDone("t1".into()))]
    );
    assert!(w.tasks.take_intents().is_empty(), "drained once");
}

#[test]
fn without_edit_rights_no_key_writes() {
    let mut t = ui((1..=2).map(task).collect(), "b1");
    t.set_can_edit(false);
    t.key(TaskKey::ToggleDone);
    t.key(TaskKey::DeleteTask);
    assert!(t.take_intents().is_empty());
}

#[test]
fn a_pick_is_a_request_applied_in_the_same_flush() {
    let mut t = ui((1..=2).map(task).collect(), "b1");
    t.act(|t| t.out.request(UiRequest::Pick("all".into())));
    assert_eq!(t.place(), "all");
}
