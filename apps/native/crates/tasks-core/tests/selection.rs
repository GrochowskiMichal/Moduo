//! NT-15 contract: the selection model and the cursor's backstop, one to one from
//! `apps/app/src/features/tasks/selection.test.ts` (all 13 cases: nine of the selection model,
//! four of the backstop), against `apps/app/src/features/tasks/selection.ts`. The cursor's
//! movement (`task-list-view.tsx` :1069, the List's ↓ j ↑ k) and the neighbour the frame prefers
//! when the selected task leaves (AC9) close the file; they have no TS case of their own.
//!
//! The trap: the cursor has one owner (`PlanState`); these pure functions are what it, and every
//! view that reports a gesture, agree on, so the List and the page can never pick differently.

use moduo_tasks_core::selection::{
    backstop_pick, extend_selection, in_view_order, is_multi, neighbour_pick, prune_selection,
    select_all, select_mods_of, select_with, step_cursor, BackstopInput, SelectMods, TaskSelection,
    PLAIN_SELECT,
};

const ORDER: &[&str] = &["a", "b", "c", "d", "e"];
const TOGGLE: SelectMods = SelectMods {
    range: false,
    toggle: true,
};
const RANGE: SelectMods = SelectMods {
    range: true,
    toggle: false,
};

fn sorted(ids: &[String]) -> Vec<String> {
    let mut v = ids.to_vec();
    v.sort();
    v
}

fn none() -> TaskSelection {
    TaskSelection::default()
}

// ── the selection model (AC11.9) ─────────────────────────────────────────────

#[test]
fn a_click_selects_one_task_the_cursor_no_set() {
    let r = select_with(&none(), Some("a"), "c", PLAIN_SELECT, ORDER);
    assert_eq!(r.cursor.as_deref(), Some("c"));
    assert!(!is_multi(&r.selection));
}

#[test]
fn cmd_click_starts_from_the_cursor_adds_and_takes_one_out() {
    let two = select_with(&none(), Some("a"), "c", TOGGLE, ORDER);
    assert_eq!(sorted(&two.selection.ids), ["a", "c"]);
    assert_eq!(two.cursor.as_deref(), Some("c"));
    let three = select_with(&two.selection, two.cursor.as_deref(), "e", TOGGLE, ORDER);
    assert_eq!(three.selection.ids.len(), 3);
    let back = select_with(
        &three.selection,
        three.cursor.as_deref(),
        "e",
        TOGGLE,
        ORDER,
    );
    assert_eq!(sorted(&back.selection.ids), ["a", "c"]);
    assert_eq!(back.cursor.as_deref(), Some("c"));
}

#[test]
fn taking_the_second_last_one_out_leaves_the_other_as_the_cursor() {
    let two = select_with(&none(), Some("a"), "c", TOGGLE, ORDER);
    let one = select_with(&two.selection, two.cursor.as_deref(), "c", TOGGLE, ORDER);
    assert!(!is_multi(&one.selection));
    assert_eq!(one.cursor.as_deref(), Some("a"));
}

#[test]
fn shift_click_selects_the_range_from_the_cursor_in_the_views_order_either_way() {
    let down = select_with(&none(), Some("b"), "d", RANGE, ORDER);
    assert_eq!(in_view_order(&down.selection.ids, ORDER), ["b", "c", "d"]);
    assert_eq!(down.cursor.as_deref(), Some("d"));
    // A second ⇧-click re-draws the range from the same anchor.
    let up = select_with(&down.selection, down.cursor.as_deref(), "a", RANGE, ORDER);
    assert_eq!(in_view_order(&up.selection.ids, ORDER), ["a", "b"]);
}

#[test]
fn shift_down_and_up_grow_and_shrink_the_range_from_the_anchor() {
    let one = extend_selection(&none(), Some("b"), 1, ORDER).unwrap();
    assert_eq!(in_view_order(&one.selection.ids, ORDER), ["b", "c"]);
    let two = extend_selection(&one.selection, one.cursor.as_deref(), 1, ORDER).unwrap();
    assert_eq!(in_view_order(&two.selection.ids, ORDER), ["b", "c", "d"]);
    let back = extend_selection(&two.selection, two.cursor.as_deref(), -1, ORDER).unwrap();
    assert_eq!(in_view_order(&back.selection.ids, ORDER), ["b", "c"]);
    assert!(extend_selection(&none(), Some("e"), 1, ORDER).is_none());
}

#[test]
fn cmd_a_selects_every_task_the_view_shows_and_keeps_the_cursor() {
    let all = select_all(Some("c"), ORDER).unwrap();
    assert_eq!(all.selection.ids.len(), 5);
    assert_eq!(all.cursor.as_deref(), Some("c"));
    assert!(select_all(Some("a"), &["a"]).is_none());
}

#[test]
fn a_task_that_leaves_is_dropped_one_left_is_the_cursor_again() {
    let all = select_all(Some("c"), ORDER).unwrap();
    let kept = prune_selection(&all.selection, Some("c"), |id| id != "e", ORDER).unwrap();
    assert_eq!(kept.selection.ids.len(), 4);
    let one = prune_selection(&kept.selection, Some("c"), |id| id == "a", ORDER).unwrap();
    assert!(!is_multi(&one.selection));
    assert_eq!(one.cursor.as_deref(), Some("a"));
    assert!(prune_selection(&none(), Some("a"), |_| false, &[] as &[&str]).is_none());
}

#[test]
fn a_selection_keeps_off_screen_tasks_the_views_order_only_sorts_them() {
    let ids: Vec<String> = ["z", "b", "a"].iter().map(|s| s.to_string()).collect();
    assert_eq!(in_view_order(&ids, ORDER), ["a", "b", "z"]);
}

#[test]
fn reads_cmd_or_ctrl_as_one_more_shift_as_a_range() {
    assert!(select_mods_of(false, false, true).toggle);
    assert!(select_mods_of(true, false, false).range);
}

// ── the cursor's backstop (MOD-122, MOD-124) ─────────────────────────────────

fn in_scope(id: &str) -> bool {
    ["a", "b", "c", "s1"].contains(&id)
}

fn base() -> BackstopInput<'static> {
    BackstopInput {
        selected_id: None,
        selected_parent_id: None,
        in_scope: &in_scope,
        list_order: None,
        first_in_scope: Some("a"),
    }
}

/// `undefined` (leave the selection) is `None`; `null` (pick nothing) is `Some(None)`.
fn pick(id: &str) -> Option<Option<String>> {
    Some(Some(id.into()))
}

#[test]
fn keeps_a_selection_in_scope_or_a_subtask_whose_parent_is() {
    assert_eq!(
        backstop_pick(&BackstopInput {
            selected_id: Some("b"),
            ..base()
        }),
        None
    );
    assert_eq!(
        backstop_pick(&BackstopInput {
            selected_id: Some("sub"),
            selected_parent_id: Some("s1"),
            ..base()
        }),
        None
    );
}

#[test]
fn with_nothing_it_can_keep_picks_the_scopes_first_task_outside_the_list() {
    assert_eq!(backstop_pick(&base()), pick("a"));
    assert_eq!(
        backstop_pick(&BackstopInput {
            selected_id: Some("gone"),
            ..base()
        }),
        pick("a")
    );
    assert_eq!(
        backstop_pick(&BackstopInput {
            first_in_scope: None,
            selected_id: Some("gone"),
            ..base()
        }),
        Some(None)
    );
}

#[test]
fn while_the_list_is_in_the_centre_picks_the_first_row_it_shows_never_one_it_hides() {
    // "a" sits in a closed Backlog line: the List shows c, then b.
    assert_eq!(
        backstop_pick(&BackstopInput {
            list_order: Some(&["c", "b"]),
            ..base()
        }),
        pick("c")
    );
    // A row the List still shows that left the scope isn't a pick.
    assert_eq!(
        backstop_pick(&BackstopInput {
            list_order: Some(&["gone", "b"]),
            ..base()
        }),
        pick("b")
    );
}

#[test]
fn with_no_row_shown_every_group_folded_it_picks_nothing_the_same_pick_is_no_change() {
    assert_eq!(
        backstop_pick(&BackstopInput {
            list_order: Some(&[]),
            selected_id: Some("gone"),
            ..base()
        }),
        Some(None)
    );
    assert_eq!(
        backstop_pick(&BackstopInput {
            list_order: Some(&[]),
            ..base()
        }),
        None
    );
    // A task still in scope stays, shown or not: the List decides what to do with it.
    assert_eq!(
        backstop_pick(&BackstopInput {
            list_order: Some(&[]),
            selected_id: Some("a"),
            ..base()
        }),
        None
    );
}

// ── native additions: the cursor's movement and the neighbour (no TS case) ───

/// `task-list-view.tsx` :1069: no cursor (or one not shown) lands on the first row; a step stops
/// at either end.
#[test]
fn down_and_up_move_one_row_and_stop_at_the_ends() {
    assert_eq!(step_cursor(None, 1, ORDER).as_deref(), Some("a"));
    assert_eq!(step_cursor(None, -1, ORDER).as_deref(), Some("a"));
    assert_eq!(step_cursor(Some("gone"), 1, ORDER).as_deref(), Some("a"));
    assert_eq!(step_cursor(Some("b"), 1, ORDER).as_deref(), Some("c"));
    assert_eq!(step_cursor(Some("b"), -1, ORDER).as_deref(), Some("a"));
    assert_eq!(step_cursor(Some("a"), -1, ORDER).as_deref(), Some("a"));
    assert_eq!(step_cursor(Some("e"), 1, ORDER).as_deref(), Some("e"));
    assert_eq!(step_cursor(None, 1, &[] as &[&str]), None);
}

/// AC9: the selected task left the list: the row after it, else the one before it.
#[test]
fn a_task_that_leaves_hands_the_cursor_to_a_neighbour() {
    let now: &[&str] = &["a", "b", "d", "e"];
    assert_eq!(neighbour_pick("c", ORDER, now).as_deref(), Some("d"));
    assert_eq!(
        neighbour_pick("e", ORDER, &["a", "b"]).as_deref(),
        Some("b")
    );
    assert_eq!(neighbour_pick("c", ORDER, &[] as &[&str]), None);
    assert_eq!(neighbour_pick("z", ORDER, now), None);
}
