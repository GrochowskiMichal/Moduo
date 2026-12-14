//! NT-17 contract: the row's context menu (AC8 its part): Rename, Mark done / Mark not done,
//! Delete from `task-context-menu.tsx` :128-220, acting on the pressed row, not the cursor's.
//! Without edit rights the write items are disabled. The right press and the drawn menu wait for
//! the drawing; the menu is read as `Choices`.

use crate::list_support;

use list_support::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_ui::intent::ListIntent;
use moduo_tasks_ui::list::TITLE_EDIT_KEY;
use moduo_tasks_ui::TasksIntent;

fn menu_pick(t: &mut moduo_tasks_ui::TasksUi, row: &str, item: &str) -> bool {
    t.act(|t| t.list.open_row_menu(row));
    let menu = t.list.row_menu(&t.ctx).expect("the row menu is open");
    choose(t, &menu, item)
}

#[test]
fn the_menu_acts_on_the_pressed_row() {
    let mut t = ui((0..20).map(task).collect(), "b1");
    cursor(&mut t, "t1");
    t.take_intents();

    menu_pick(&mut t, "t3", "row-done");
    assert_eq!(
        t.take_intents(),
        vec![TasksIntent::List(ListIntent::ToggleDone("t3".into()))],
        "the pressed row, not the cursor's"
    );

    menu_pick(&mut t, "t5", "row-delete");
    assert_eq!(
        t.take_intents(),
        vec![TasksIntent::List(ListIntent::Delete("t5".into()))]
    );

    menu_pick(&mut t, "t7", "row-rename");
    assert_eq!(
        t.list.editing_id(),
        Some("t7"),
        "Rename edits that row's title in place"
    );
    assert_eq!(t.take_focus().as_deref(), Some(TITLE_EDIT_KEY));
    assert_eq!(t.cursor(), Some("t1"), "the cursor stays");
}

#[test]
fn a_done_row_offers_mark_not_done() {
    let mut tasks: Vec<Task> = (0..5).map(task).collect();
    tasks[2].status = TaskStatus::Done;
    let mut t = ui(tasks, "b1");
    // Display hides completed tasks behind the list's end line (NV-10): show them.
    list(&mut t, |l, ctx, _| l.toggle_done_shown(ctx));
    assert!(rows(&t).contains(&"t2".to_string()));
    let words = |t: &moduo_tasks_ui::TasksUi, id: &str| {
        t.list
            .row_menu_for(id, &t.ctx)
            .find("row-done")
            .map(|c| c.label.clone())
    };
    assert_eq!(words(&t, "t2").as_deref(), Some("Mark not done"));
    assert_eq!(words(&t, "t1").as_deref(), Some("Mark done"));
}

#[test]
fn without_edit_rights_the_write_items_do_nothing() {
    let mut t = ui((0..20).map(task).collect(), "b1");
    t.set_can_edit(false);
    t.take_intents();
    for item in ["row-done", "row-delete", "row-rename"] {
        assert!(!menu_pick(&mut t, "t2", item), "{item} is disabled");
    }
    assert!(t.take_intents().is_empty());
    assert_eq!(t.list.editing_id(), None);
}

#[test]
fn a_wont_do_row_offers_reopen() {
    let mut tasks: Vec<Task> = (0..3).map(task).collect();
    tasks[1].status = TaskStatus::Archived;
    let mut t = ui(tasks, "b1");
    // Won't do sits in its own place; the selected one stays in view (NV-10).
    cursor(&mut t, "t1");
    assert!(
        rows(&t).contains(&"t1".to_string()),
        "the cursor's row stays"
    );
    let menu = t.list.row_menu_for("t1", &t.ctx);
    assert_eq!(
        menu.find("row-done").map(|c| c.label.as_str()),
        Some("Reopen")
    );
}
