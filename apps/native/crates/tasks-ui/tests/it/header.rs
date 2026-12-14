//! NT-29 contract (AC12 its part): the view header's Display menu applies a choice at once and
//! remembers it per place; under a sort other than Manual the "Sorted by … · Back to manual order"
//! line explains why a drag is off; the view switch offers List, Board and Timeline. React:
//! `plan-view-header.tsx`, `display.ts`. The menu's own triggers wait for the drawing.

use crate::list_support;

use list_support::*;
use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_core::GroupBy;
use moduo_tasks_ui::list::VIEW_SWITCH;
use moduo_tasks_ui::TasksIntent;
use serde_json::json;

#[test]
fn a_choice_applies_at_once_and_is_remembered_per_place() {
    let mut t = ui((0..3).map(task).collect(), "all");
    list(&mut t, |l, ctx, out| {
        l.set_display_field("group", json!("priority"), ctx, out)
    });
    assert_eq!(t.list.effective_group_by(), GroupBy::Priority, "at once");
    let saved = t.take_intents().into_iter().any(|i| {
        matches!(i, TasksIntent::SaveDisplay { place, display }
            if place == "all" && display.group == GroupBy::Priority)
    });
    assert!(saved, "kept for the place");
    t.pick("b2");
    assert_ne!(
        t.list.effective_group_by(),
        GroupBy::Priority,
        "another place keeps its own"
    );
    t.pick("all");
    assert_eq!(
        t.list.effective_group_by(),
        GroupBy::Priority,
        "remembered for All"
    );
}

#[test]
fn the_sorted_line_offers_back_to_manual() {
    let mut t = ui((0..3).map(task).collect(), "b1");
    assert_eq!(t.list.sorted_line(), None, "manual order: no line");
    list(&mut t, |l, ctx, out| {
        l.set_display_field("order", json!("due"), ctx, out)
    });
    assert_eq!(t.list.sorted_line().as_deref(), Some("Sorted by due date"));
    list(&mut t, |l, ctx, out| l.back_to_manual(ctx, out));
    assert_eq!(t.list.sorted_line(), None, "back to manual");
}

#[test]
fn the_view_switch_offers_list_board_timeline() {
    let labels: Vec<&str> = VIEW_SWITCH.iter().map(|v| v.label).collect();
    assert_eq!(labels, ["List", "Board", "Timeline"]);
    let mut t = ui((0..3).map(task).collect(), "b1");
    list(&mut t, |l, ctx, out| {
        l.set_layout(TaskLayout::Board, ctx, out)
    });
    assert_eq!(t.layout(), TaskLayout::Board);
}
