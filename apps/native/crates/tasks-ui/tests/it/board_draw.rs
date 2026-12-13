//! NT-38, NT-39, NV-13 drawn (the old GPUI `board.rs`, `board_parity.rs` and the board half of
//! `drag.rs`, ported headless): columns take `--board-col-w`, a folded column is a 32 px button,
//! cards carry their glyph, meta and initials, a column of 400 builds only what shows, lanes keep
//! the column width, and a card dragged to another column takes its status.

use crate::board_fixtures;
use crate::canvas_support;

use std::collections::HashMap;
use std::sync::Arc;

use board_fixtures::*;
use canvas_support::*;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::display::BoardLanes;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::board_view;
use moduo_tasks_ui::{TasksIntent, TasksUi};
use moduo_ui::primitives::DRAG_SOURCE_OPACITY;
use moduo_ui::rune::Runtime;
use moduo_ui::Token;

const WINDOW: (f32, f32) = (1400.0, 800.0);

fn draw(t: &TasksUi, ov: &mut moduo_ui::primitives::Overlays) -> moduo_ui::rune::El {
    board_view::<Host>(t, ov)
}

fn mounted() -> TasksUi {
    let mut t0 = card("t0", "a", "s-todo");
    t0.assignee_id = Some("u1".into());
    t0.priority = Some(PriorityLevel::High);
    t0.due_on = Some("2026-10-12".into());
    let mut t1 = card("t1", "b", "s-todo");
    t1.assignee_id = Some("u2".into());
    let tasks = vec![
        t0,
        t1,
        card("tb", "c", "s-backlog"),
        card("t2", "d", "s-doing"),
    ];
    let mut t = mount(tasks.iter().map(|t| t.to_owned_row()).collect());
    let mut comments = HashMap::new();
    comments.insert("t0".to_string(), 2usize);
    let base = snap(tasks);
    t.set_snapshot(Arc::new(
        Snapshot {
            comment_counts: Arc::new(comments),
            ..(*base).clone()
        }
        .indexed(),
    ));
    t.set_people(
        [
            ("u1".to_string(), "Pat Morgan".to_string()),
            ("u2".to_string(), "Ana Kowalska".to_string()),
        ]
        .into_iter()
        .collect(),
    );
    t.take_intents();
    t
}

fn drawn(t: TasksUi) -> Runtime<Host> {
    mount_view(t, draw, WINDOW)
}

#[test]
fn columns_take_the_board_width_and_a_header_with_count_and_add() {
    let rt = drawn(mounted());
    assert_eq!(rect(&rt, "colcell-s-todo")[2], token_px(Token::BoardColW));
    assert_eq!(label(&rt, "col-s-todo-count").as_deref(), Some("2"));
    assert_eq!(
        label(&rt, "col-s-todo-add").as_deref(),
        Some("Add a task to To do")
    );
    assert!(live(&rt, "col-s-todo-mark").is_some(), "the status mark");
    assert!(
        live(&rt, "colcell-s-done-empty").is_some(),
        "an empty column says so"
    );
}

#[test]
fn a_folded_column_is_a_small_button_with_its_count_and_unfolds() {
    let mut rt = drawn(mounted());
    assert_eq!(
        label(&rt, "col-s-backlog-toggle").as_deref(),
        Some("Backlog, 1 task, unfold")
    );
    assert_eq!(rect(&rt, "col-s-backlog-toggle")[2], 32.0);
    assert!(live(&rt, "card-tb").is_none(), "Backlog starts folded");
    click_on(&mut rt, "col-s-backlog-toggle");
    assert!(live(&rt, "card-tb").is_some(), "the press unfolds it");
    assert!(ran(&mut rt).iter().any(|i| matches!(
        i,
        TasksIntent::SaveFold { group, folded: false, .. } if group == "s-backlog"
    )));
}

#[test]
fn a_card_leads_with_its_glyph_and_carries_its_meta_and_initials() {
    let rt = drawn(mounted());
    assert_eq!(label(&rt, "card-t0").as_deref(), Some("Card t0"));
    assert_eq!(label(&rt, "card-t0-glyph").as_deref(), Some("To do"));
    assert!(label(&rt, "card-t0-date").is_some(), "the due date");
    assert_eq!(
        label(&rt, "card-t0-comments").as_deref(),
        Some("2 comments")
    );
    assert_eq!(
        label(&rt, "card-t0-assignee").as_deref(),
        Some("Assignee: Pat Morgan")
    );
    assert_eq!(label(&rt, "card-t0-face-initials").as_deref(), Some("PM"));
    assert_eq!(label(&rt, "card-t1-face-initials").as_deref(), Some("AK"));
}

#[test]
fn a_press_puts_the_cursor_on_the_card() {
    let mut rt = drawn(mounted());
    click_on(&mut rt, "card-t1");
    assert_eq!(rt.state.t.ctx.cursor.as_deref(), Some("t1"));
}

#[test]
fn a_column_with_400_cards_builds_only_what_is_visible() {
    let tasks = (0..400)
        .map(|i| card(&format!("t{i}"), &format!("{i:05}"), "s-todo"))
        .collect();
    let rt = drawn(mount(tasks));
    assert!(live(&rt, "card-t0").is_some());
    // The stack keys each built card by its id; a card's own parts carry a suffix.
    let built = rt
        .elements()
        .iter()
        .filter(|e| {
            !e.exiting
                && e.key.as_deref().is_some_and(|k| {
                    k.strip_prefix("card-t")
                        .is_some_and(|n| n.chars().all(|c| c.is_ascii_digit()))
                })
        })
        .count();
    assert!(built > 0 && built < 120, "built {built} of 400 cards");
}

#[test]
fn lanes_keep_the_column_width_under_a_lane_header() {
    let mut t = mounted();
    let mut tasks: Vec<_> = t
        .ctx
        .snapshot
        .tasks
        .iter()
        .map(|t| t.to_owned_row())
        .collect();
    tasks[0].priority = Some(PriorityLevel::High);
    t.set_snapshot(snap(tasks));
    board_layout(&mut t, BoardLanes::Priority);
    t.take_intents();
    let rt = drawn(t);
    assert!(label(&rt, "lane-high")
        .unwrap_or_default()
        .starts_with("High"));
    assert!(live(&rt, "lane-unset").is_some(), "and one for no priority");
    assert_eq!(
        rect(&rt, "lane-high-col-s-todo")[2],
        token_px(Token::BoardColW)
    );
}

#[test]
fn a_card_dragged_to_another_column_takes_its_status() {
    let mut rt = drawn(mounted());
    let from = center(&rt, "card-t0");
    let doing = rect(&rt, "colcell-s-doing");
    let to = (doing[0] + doing[2] / 2.0, doing[1] + doing[3] / 2.0);
    drag_to(&mut rt, from, to);
    assert_eq!(rt.state.t.board.dragging(), Some("t0"));
    assert!(live(&rt, "board-drag-capture").is_some());
    let fade = get(&rt, "card-t0").opacity;
    assert!(
        (fade - DRAG_SOURCE_OPACITY).abs() < 0.01,
        "the dragged card fades where it sits: {fade}"
    );
    release(&mut rt, to);
    let drops: Vec<_> = ran(&mut rt)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Drop(w) => Some(w),
            _ => None,
        })
        .collect();
    assert_eq!(drops.len(), 1, "one drop: {drops:?}");
    assert_eq!(drops[0].task_id, "t0");
    assert_eq!(drops[0].status_id.as_deref(), Some("s-doing"));
    assert!(rt.state.t.board.dragging().is_none());
}

#[test]
fn the_columns_menu_folds_it() {
    let mut rt = drawn(mounted());
    click_on(&mut rt, "col-s-todo-more");
    assert!(
        live(&rt, "board-fold").is_some(),
        "the ⋯ menu opens with Fold"
    );
    click_on(&mut rt, "board-fold");
    assert!(rt.state.t.board.folded(column(&rt.state.t, "s-todo")));
    assert!(
        live(&rt, "col-s-todo-toggle").is_some(),
        "now a folded button"
    );
}
