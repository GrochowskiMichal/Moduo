//! NT-38 contract (AC15 its part): the Board shows a project's statuses as columns with their
//! counts, Backlog folded, optional lanes, and cards. React: `task-board-view.tsx` (column :1195,
//! lanes :1300), `board-columns.ts`. The drawing's virtualization case waits for the drawing.
//!
//! The traps: cards take facts, never the store; the Board's folds are its own
//! (`board_fold_key`), loaded with `LoadFolds` and saved with `SaveFold`, never the List's.

use crate::board_fixtures;

use board_fixtures::*;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::display::BoardLanes;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::{Reply, TasksIntent, TasksUi, UiRequest};

#[test]
fn columns_lanes_counts_and_folds() {
    let tasks = vec![
        card("tb", "a", "s-backlog"),
        card("t0", "b", "s-todo"),
        card("t1", "c", "s-todo"),
        card("t2", "d", "s-doing"),
    ];
    let mut t = mount(tasks);
    for (col, name) in [
        ("s-todo", "To do"),
        ("s-doing", "Doing"),
        ("s-done", "Done"),
    ] {
        let l = &column(&t, col).label;
        assert!(l.starts_with(name), "{col}: {l}");
    }
    assert_eq!(column(&t, "s-todo").tasks.len(), 2);
    for id in ["t0", "t1", "t2", "tb"] {
        assert!(t.board.facts(id).is_some(), "{id} has a card");
    }
    // Backlog starts folded: its card hides until the column opens; the fold goes to the owner.
    assert!(
        t.board.folded(column(&t, "s-backlog")),
        "Backlog starts folded"
    );
    t.act(|t| t.board.toggle_fold("s-backlog", &mut t.out));
    assert!(!t.board.folded(column(&t, "s-backlog")));
    let saved: Vec<_> = t
        .take_intents()
        .into_iter()
        .filter(|i| matches!(i, TasksIntent::SaveFold { .. }))
        .collect();
    assert_eq!(
        saved,
        vec![TasksIntent::SaveFold {
            key: "w:p1:board:status".into(),
            group: "s-backlog".into(),
            folded: false,
        }]
    );

    // Lanes by priority: one lane per value in use.
    let mut tasks: Vec<Task> = vec![card("t0", "b", "s-todo"), card("t1", "c", "s-todo")];
    tasks[0].priority = Some(PriorityLevel::High);
    t.set_snapshot(snap(tasks));
    board_layout(&mut t, BoardLanes::Priority);
    let lanes: Vec<&str> = t.board.lanes().iter().map(|l| l.key.as_str()).collect();
    assert!(lanes.contains(&"high"), "a lane for High: {lanes:?}");
    assert!(
        lanes.contains(&"unset"),
        "and one for no priority: {lanes:?}"
    );
}

#[test]
fn the_folds_are_loaded_under_the_boards_own_key() {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(snap(vec![card("tb", "a", "s-backlog")]));
    t.pick("p1");
    board_layout(&mut t, BoardLanes::None);
    let key = "w:p1:board:status".to_string();
    assert!(t
        .take_intents()
        .contains(&TasksIntent::LoadFolds { key: key.clone() }));
    // Another key's answer is not the Board's.
    t.reply(Reply::BoardFolds {
        key: "w:p1:status".into(),
        folds: [("s-backlog".to_string(), false)].into_iter().collect(),
    });
    assert!(t.board.folded(column(&t, "s-backlog")));
    t.reply(Reply::BoardFolds {
        key,
        folds: [("s-backlog".to_string(), false)].into_iter().collect(),
    });
    assert!(!t.board.folded(column(&t, "s-backlog")));
}

#[test]
fn a_columns_plus_opens_quick_add_for_the_place() {
    let mut t = mount(vec![card("t0", "a", "s-todo")]);
    let (ctx, out) = (&t.ctx, &mut t.out);
    t.board.add("s-todo", ctx, out);
    assert!(t.out.requests.contains(&UiRequest::OpenCapture {
        place: "p1".into(),
        queue: false,
    }));
}

/// NT-58 (AC8 its part): the cursor walks a 400-card column, and each move asks the column to
/// scroll its card into view once (`scroll_seq`). The scroll itself waits for the drawing.
#[test]
fn two_hundred_down_presses_keep_the_cursors_card_on_screen() {
    let tasks: Vec<Task> = (0..400)
        .map(|i| card(&format!("t{i}"), &format!("{i:05}"), "s-todo"))
        .collect();
    let mut t = mount(tasks);
    click(&mut t, "t0");
    assert_eq!(t.cursor(), Some("t0"));
    let seq = t.board.scroll_seq();
    for i in 1..=200 {
        t.key(TaskKey::CursorNext);
        let want = format!("t{i}");
        assert_eq!(t.cursor(), Some(want.as_str()));
    }
    assert!(t.board.scroll_seq() >= seq + 200, "one scroll per move");
}

#[test]
fn a_card_dragged_to_another_column_takes_its_status() {
    let mut t = mount(vec![card("t0", "a", "s-todo"), card("t1", "b", "s-doing")]);
    t.act(|t| {
        let (ctx, out) = (&t.ctx, &mut t.out);
        t.board.drop_on("t0", "colcell-s-doing", None, ctx, out)
    });
    let drops: Vec<_> = t
        .take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Drop(w) => Some(w),
            _ => None,
        })
        .collect();
    assert_eq!(drops.len(), 1);
    assert_eq!(drops[0].task_id, "t0");
    assert_eq!(drops[0].status_id.as_deref(), Some("s-doing"));
}

#[test]
fn a_drag_resolves_the_cell_under_the_pointer_at_the_release() {
    use moduo_tasks_ui::board::Bounds;
    let mut t = mount(vec![card("t0", "a", "s-todo"), card("t1", "b", "s-doing")]);
    t.board
        .record_rect("cell:colcell-s-todo", Bounds::new(0.0, 0.0, 280.0, 600.0));
    t.board.record_rect(
        "cell:colcell-s-doing",
        Bounds::new(292.0, 0.0, 280.0, 600.0),
    );
    t.act(|t| t.board.press_card("t0", (10.0, 10.0), &t.ctx));
    t.board.drag_move((12.0, 10.0), true);
    assert_eq!(t.board.dragging(), None, "under the threshold");
    t.board.drag_move((200.0, 10.0), true);
    assert_eq!(t.board.dragging(), Some("t0"));
    t.board.drag_move((400.0, 10.0), true);
    t.act(|t| {
        let (ctx, out) = (&t.ctx, &mut t.out);
        t.board.drag_up((350.0, 50.0), ctx, out)
    });
    assert!(t
        .take_intents()
        .iter()
        .any(|i| matches!(i, TasksIntent::Drop(w) if w.status_id.as_deref() == Some("s-doing"))));
    assert_eq!(t.board.dragging(), None);
}
