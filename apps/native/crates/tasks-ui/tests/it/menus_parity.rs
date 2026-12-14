//! NV-16 contract (AC13, the menus part): the List's menus and pickers as React has them, read as
//! data (`Choices`, the Display rows, the Filter dimensions). Where each opens, its width in px
//! and the rows' vertical order on screen wait for the drawing.
//! - The row menu (`task-context-menu.tsx` :128-220, `w-48`): Rename, Mark done, Status…, Focus on
//!   this ⇧F, Add to Focus Q, | Schedule…, Set due date…, Move to project…, | Priority ›,
//!   Energy ›, | Copy link, Delete.
//! - The status picker (`w-56`) opens on the pressed row and moves no cursor.
//! - The date picker: Today · Tomorrow · Next week and clearing; the cursor stays.
//! - Filter: the dimensions in order, each opening its values.
//! - Display: rows of a label and a control, and Reset to default.

use crate::list_support;

use jiff::civil::date;
use jiff::tz::TimeZone;
use list_support::*;
use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::display::CompletedMode;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::list::Picker;
use moduo_tasks_ui::{TasksIntent, TasksUi};

fn utc(y: i16, m: i8, d: i8) -> String {
    date(y, m, d)
        .at(0, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

/// Six tasks in b1; t1 is due Wed 7 Oct (late against the clock's Fri 9 Oct).
fn mount() -> TasksUi {
    let mut tasks: Vec<Task> = (0..6).map(task).collect();
    tasks[1].due_on = Some("2026-10-07".into());
    tasks[1].due_date = Some(utc(2026, 10, 7));
    ui(tasks, "b1")
}

fn edits(t: &mut TasksUi) -> Vec<TaskEdit> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Edit(e) => Some(e),
            _ => None,
        })
        .collect()
}

#[test]
fn the_row_menu_holds_reacts_items_in_order() {
    let t = mount();
    let menu = t.list.row_menu_for("t2", &t.ctx);
    let ids: Vec<&str> = menu
        .items
        .iter()
        .filter(|c| !c.label.is_empty())
        .map(|c| c.id.as_str())
        .collect();
    assert_eq!(
        ids,
        [
            "row-rename",
            "row-done",
            "row-status",
            "row-focus-on",
            "row-queue",
            "row-schedule",
            "row-due",
            "row-move",
            "row-priority",
            "row-energy",
            "row-copy-link",
            "row-delete",
        ]
    );
    assert_eq!(
        menu.labels(),
        [
            "Rename",
            "Mark done",
            "Status…",
            "Focus on this",
            "Add to Focus",
            "Schedule…",
            "Set due date…",
            "Move to project…",
            "Priority",
            "Energy",
            "Copy link",
            "Delete",
        ]
    );
    assert_eq!(menu.width_steps, Some(48.), "w-48 (12rem)");
}

#[test]
fn status_opens_the_status_picker_on_the_pressed_row() {
    let mut t = mount();
    cursor(&mut t, "t0");
    t.act(|t| t.list.open_row_menu("t3"));
    let menu = t.list.row_menu(&t.ctx).unwrap();
    assert_eq!(menu.find("row-status").unwrap().label, "Status…");
    run_choice(&mut t, &menu, "row-status");
    assert_eq!(
        t.list.picker(),
        Some((Picker::Status, "t3")),
        "the status picker opens on t3"
    );
    let picker = t.list.picker_choices(&t.ctx).unwrap();
    run_choice(&mut t, &picker, "status-in_progress");
    assert!(
        matches!(edits(&mut t).last(), Some(TaskEdit::Status { id, .. }) if id == "t3"),
        "the pick is t3's"
    );
    assert_eq!(t.list.picker(), None, "a pick closes the picker");
    assert_eq!(t.cursor(), Some("t0"), "the cursor stays");
}

#[test]
fn the_glyphs_status_picker_lists_the_statuses() {
    let mut t = mount();
    cursor(&mut t, "t0");
    t.act(|t| t.list.open_picker_on(Picker::Status, "t2", &t.ctx));
    let picker = t.list.picker_choices(&t.ctx).unwrap();
    assert_eq!(picker.width_steps, Some(56.), "w-56 (14rem)");
    assert_eq!(picker.find("status-todo").unwrap().label, "To do");
    run_choice(&mut t, &picker, "status-done");
    assert!(
        matches!(edits(&mut t).last(), Some(TaskEdit::Status { id, .. }) if id == "t2"),
        "the pick is t2's"
    );
    assert_eq!(t.cursor(), Some("t0"), "the cursor stays");
}

#[test]
fn the_date_opens_the_due_date_choices() {
    let mut t = mount();
    cursor(&mut t, "t0");
    t.act(|t| t.list.open_picker_on(Picker::Due, "t1", &t.ctx));
    let picker = t.list.picker_choices(&t.ctx).unwrap();
    for (id, words) in [
        ("due-today", "Today"),
        ("due-tomorrow", "Tomorrow"),
        ("due-next-week", "Next week"),
        ("due-none", "No date"),
    ] {
        assert_eq!(
            picker.find(id).map(|c| c.label.as_str()),
            Some(words),
            "{id}"
        );
    }
    assert_eq!(t.cursor(), Some("t0"), "the cursor stays");
    run_choice(&mut t, &picker, "due-tomorrow");
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::Patch {
            id: "t1".into(),
            change: TaskChange {
                due_on: Some(Some("2026-10-10".into())),
                due_date: Some(Some(utc(2026, 10, 10))),
                ..TaskChange::default()
            }
        }]
    );
}

#[test]
fn filter_lists_the_dimensions_then_their_values() {
    let mut t = mount();
    let dims = t.list.filter_dimensions(&t.ctx);
    let named: Vec<(&str, &str)> = dims
        .iter()
        .take(10)
        .map(|d| (d.id.as_str(), d.label.as_str()))
        .collect();
    assert_eq!(
        named,
        [
            ("project", "Project"),
            ("assignee", "Assignee"),
            ("creator", "Creator"),
            ("tag", "Tag"),
            ("status", "Status"),
            ("completed", "Completed"),
            ("priority", "Priority"),
            ("energy", "Energy"),
            ("due", "Due date"),
            ("scheduled", "Scheduled"),
        ]
    );
    let priority = dims.iter().find(|d| d.id == "priority").unwrap();
    assert_eq!(priority.options[0], ("high".into(), "High".into()));
    list(&mut t, |l, ctx, _| l.toggle_filter("priority", "high", ctx));
    assert_eq!(
        t.list.filters_json().len(),
        1,
        "one condition: Priority is High"
    );
}

#[test]
fn display_is_a_panel_of_rows() {
    let mut t = mount();
    let rows: Vec<(&str, &str)> = t
        .list
        .display_rows(&t.ctx)
        .iter()
        .map(|r| (r.control.id, r.control.label))
        .collect();
    for want in [
        ("layout", "Layout"),
        ("group", "Group by"),
        ("order", "Order by"),
        ("completed", "Completed"),
        ("subtasks", "Subtasks"),
        ("rows", "Rows"),
        ("properties", "Show on rows"),
    ] {
        assert!(rows.contains(&want), "{want:?} in {rows:?}");
    }
    let at = |id: &str| rows.iter().position(|r| r.0 == id).unwrap();
    assert!(at("layout") < at("group") && at("group") < at("order"));
    assert!(at("completed") < at("subtasks") && at("rows") < at("properties"));
    assert!(t.list.display_reset_disabled(), "nothing chosen yet");
    list(&mut t, |l, ctx, out| {
        l.set_display_field("completed", serde_json::json!("all"), ctx, out)
    });
    assert_eq!(
        t.list.display().completed,
        CompletedMode::All,
        "a choice applies at once"
    );
    assert!(
        !t.list.display_reset_disabled(),
        "Reset to default now resets"
    );
    assert!(t
        .take_intents()
        .iter()
        .any(|i| matches!(i, TasksIntent::SaveDisplay { .. })));
}
