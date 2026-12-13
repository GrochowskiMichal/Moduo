//! NT-46 contract: the Timeline's keys, one case per binding (`timeline-keys.ts`, keymap.md
//! "Timeline"). Editing keys (⌥←/→, ⇧D) push a `TimelineIntent`; d opens the due picker; ⇧↑/↓
//! extend the selection; Enter hands the page's cursor the task.

use crate::timeline_fixtures;

use moduo_contracts::model::Task;
use moduo_tasks_core::timeline::TimelineZoom;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::intent::TimelineIntent;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::{TasksIntent, TasksUi};
use timeline_fixtures::*;

fn tasks() -> Vec<Task> {
    vec![
        task("t0", "a", Some("2026-10-05")),
        task("t1", "b", Some("2026-10-12")),
        task("t2", "c", Some("2026-10-20")),
        task("t3", "d", None),
    ]
}

fn ui() -> TasksUi {
    mount(tasks(), "p1")
}

fn foldable_key(t: &TasksUi) -> String {
    t.timeline
        .rows()
        .iter()
        .find(|r| r.foldable)
        .map(|r| r.key.clone())
        .expect("a foldable row")
}

fn selected(t: &TasksUi) -> Vec<String> {
    t.timeline.selected().to_vec()
}

#[test]
fn the_cursor_starts_empty() {
    assert_eq!(ui().timeline.cursor(), None);
}

#[test]
fn j_and_down_move_to_the_next_row() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[0]);
    t.key(TaskKey::TimelineNext);
    assert_eq!(t.timeline.cursor(), Some(keys[1].as_str()));
    t.key(TaskKey::TimelineNext);
    assert_eq!(t.timeline.cursor(), Some(keys[2].as_str()));
}

#[test]
fn k_and_up_move_to_the_previous_row() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[2]);
    t.key(TaskKey::TimelinePrev);
    assert_eq!(t.timeline.cursor(), Some(keys[1].as_str()));
    t.key(TaskKey::TimelinePrev);
    assert_eq!(t.timeline.cursor(), Some(keys[0].as_str()));
}

#[test]
fn left_folds_and_right_unfolds_a_group() {
    let mut t = ui();
    let key = foldable_key(&t);
    put_cursor(&mut t, &key);
    t.key(TaskKey::TimelineFold);
    assert!(task_keys(&t).is_empty(), "folded: its tasks are gone");
    t.key(TaskKey::TimelineUnfold);
    assert_eq!(task_keys(&t).len(), 3);
}

#[test]
fn enter_opens_the_task() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[1]);
    t.key(TaskKey::TimelineOpen);
    assert_eq!(
        t.cursor(),
        Some("t1"),
        "the page's task: the right pane shows it"
    );
}

#[test]
fn space_toggles_the_task_in_the_selection() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[1]);
    t.key(TaskKey::TimelineToggle);
    assert_eq!(selected(&t), vec!["t1".to_string()]);
    t.key(TaskKey::TimelineToggle);
    assert!(selected(&t).is_empty());
}

#[test]
fn t_scrolls_today_back_into_view() {
    let mut t = ui();
    let start = t.timeline.scroll_left();
    t.timeline.set_scroll_left(start + 5000.);
    t.key(TaskKey::TimelineToday);
    assert_eq!(t.timeline.scroll_left(), start);
}

#[test]
fn equals_zooms_in() {
    let mut t = ui();
    assert_eq!(t.timeline.zoom_label(), "Month");
    t.key(TaskKey::TimelineZoomIn);
    assert_eq!(t.timeline.zoom_label(), "Week");
    t.key(TaskKey::TimelineZoomIn);
    assert_eq!(t.timeline.zoom_label(), "Week", "clamped at Week");
}

#[test]
fn minus_zooms_out() {
    let mut t = ui();
    t.key(TaskKey::TimelineZoomOut);
    assert_eq!(t.timeline.zoom_label(), "Quarter");
    t.key(TaskKey::TimelineZoomOut);
    assert_eq!(t.timeline.zoom_label(), "Year");
}

#[test]
fn shift_bracket_toggles_the_name_column() {
    let mut t = ui();
    assert!(t.timeline.name_column_shown());
    t.key(TaskKey::TimelineNameColumn);
    assert!(!t.timeline.name_column_shown());
    t.key(TaskKey::TimelineNameColumn);
    assert!(t.timeline.name_column_shown());
}

#[test]
fn escape_clears_the_cursor_and_the_selection() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[0]);
    t.key(TaskKey::TimelineToggle);
    t.key(TaskKey::TimelineClear);
    assert_eq!(t.timeline.cursor(), None);
    assert!(selected(&t).is_empty());
}

#[test]
fn shift_t_fits_every_dated_task_in_view() {
    let mut ts = tasks();
    ts.push(task("t9", "e", Some("2027-01-15")));
    let mut t = mount(ts, "p1");
    // The old window's track: 1400 less the 280 px names, out to the centre's edges.
    t.act(|t| t.timeline.set_track_width(1168.0, &t.ctx));
    t.key(TaskKey::TimelineFit);
    assert_eq!(
        t.timeline.zoom(),
        TimelineZoom::Quarter,
        "three months fit at Quarter"
    );
    let w = t.timeline.track_width();
    for d in ["2026-10-05", "2027-01-15"] {
        let x = t.timeline.x_on_track(day(d));
        assert!(x >= 0.0 && x <= w, "{d} in view at {x}");
    }
}

#[test]
fn cmd_a_selects_every_task() {
    let mut t = ui();
    t.key(TaskKey::TimelineSelectAll);
    let mut sel = selected(&t);
    sel.sort();
    assert_eq!(sel, vec!["t0", "t1", "t2"]);
}

#[test]
fn shift_l_selects_the_late_tasks() {
    let mut t = ui();
    t.key(TaskKey::TimelineLate);
    assert_eq!(selected(&t), vec!["t0".to_string()]);
    assert_eq!(t.timeline.cursor(), Some("task:t0"));
}

#[test]
fn alt_left_and_right_ask_to_shift_a_day() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[1]);
    t.key(TaskKey::TimelineShiftEarlier);
    t.key(TaskKey::TimelineShiftLater);
    let shift = |days| TimelineIntent::Shift {
        task_ids: vec!["t1".into()],
        days,
    };
    assert_eq!(intents(&mut t), vec![shift(-1), shift(1)]);
}

#[test]
fn alt_shift_left_and_right_ask_to_shift_a_week() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[1]);
    t.key(TaskKey::TimelineShiftEarlierWeek);
    t.key(TaskKey::TimelineShiftLaterWeek);
    let shift = |days| TimelineIntent::Shift {
        task_ids: vec!["t1".into()],
        days,
    };
    assert_eq!(intents(&mut t), vec![shift(-7), shift(7)]);
}

#[test]
fn d_opens_the_due_picker_for_the_targets() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[0]);
    t.key(TaskKey::TimelineToggle);
    t.key(TaskKey::TimelineNext);
    t.key(TaskKey::TimelineToggle);
    t.key(TaskKey::TimelineDate);
    assert_eq!(
        t.timeline.date_picker(),
        Some(&["t0".to_string(), "t1".to_string()][..])
    );
    let menu = t.timeline.date_menu(&t.ctx).expect("the due menu");
    assert_eq!(
        menu.labels(),
        vec!["Today", "Tomorrow", "Next week", "No date"]
    );
    let pick = menu
        .find("due-tomorrow")
        .and_then(|c| c.pick.clone())
        .unwrap();
    t.act(|t| pick.run(t));
    let ids: Vec<String> = t
        .take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Edit(TaskEdit::Patch { id, change }) => {
                assert_eq!(change.due_on, Some(Some("2026-10-10".into())));
                Some(id)
            }
            _ => None,
        })
        .collect();
    assert_eq!(ids, vec!["t0", "t1"], "one edit per task");
    assert_eq!(t.timeline.date_picker(), None, "picking closes it");
}

#[test]
fn shift_d_asks_to_clear_the_date() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[0]);
    t.key(TaskKey::TimelineClearDate);
    assert_eq!(
        intents(&mut t),
        vec![TimelineIntent::ClearDate(vec!["t0".into()])]
    );
}

#[test]
fn shift_down_and_up_extend_the_selection() {
    let mut t = ui();
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[1]);
    t.key(TaskKey::TimelineExtendNext);
    assert_eq!(selected(&t), vec!["t1".to_string(), "t2".to_string()]);
    assert_eq!(t.timeline.cursor(), Some(keys[2].as_str()));
    t.key(TaskKey::TimelineExtendPrev);
    assert_eq!(t.timeline.cursor(), Some(keys[1].as_str()));
    assert_eq!(selected(&t).len(), 2);
}

#[test]
fn editing_keys_do_nothing_without_edit_rights() {
    let mut t = ui();
    t.set_can_edit(false);
    let keys = task_keys(&t);
    put_cursor(&mut t, &keys[1]);
    t.key(TaskKey::TimelineShiftEarlier);
    t.key(TaskKey::TimelineDate);
    t.key(TaskKey::TimelineExtendNext);
    assert!(intents(&mut t).is_empty());
    assert_eq!(t.timeline.date_picker(), None);
    assert!(selected(&t).is_empty());
}
