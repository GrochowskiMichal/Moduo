//! NT-22 contract (AC10, AC8 its part), the List's part: a late row's Move offers Today and
//! Tomorrow; s and d open on the cursor's row. React: `task-row-cells.tsx` (`DateCell`,
//! `LateFixes`), `row-keys.ts` :96-103. The detail pane's date cases (due day and time, schedule,
//! estimate, clearing) are the Detail surface's.

use crate::list_support;

use jiff::civil::date;
use jiff::tz::TimeZone;
use list_support::*;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::TaskKey;
use moduo_tasks_ui::list::Picker;
use moduo_tasks_ui::{TasksIntent, TasksUi};

fn utc(y: i16, m: i8, d: i8, hh: i8) -> String {
    date(y, m, d)
        .at(hh, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn patch(id: &str, change: TaskChange) -> TaskEdit {
    TaskEdit::Patch {
        id: id.into(),
        change,
    }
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
fn late_fixes_offer_today_and_tomorrow() {
    let mut late = task(1);
    late.due_on = Some("2026-10-07".into());
    late.due_date = Some(utc(2026, 10, 7, 0));
    let mut t = ui(vec![task(0), late], "b1");
    assert!(
        t.list.late_fixes("t1", &t.ctx).is_none(),
        "only while selected"
    );
    cursor(&mut t, "t1");
    t.take_intents();
    let fixes = t.list.late_fixes("t1", &t.ctx).expect("t1 is late");
    assert!(fixes.break_down, "a top-level task can be broken down");
    assert_eq!(fixes.move_choices.labels(), ["Today", "Tomorrow"]);
    run_choice(&mut t, &fixes.move_choices, "move-today");
    assert_eq!(
        edits(&mut t),
        vec![patch(
            "t1",
            TaskChange {
                due_on: Some(Some("2026-10-09".into())),
                due_date: Some(Some(utc(2026, 10, 9, 0))),
                ..TaskChange::default()
            }
        )]
    );
    assert!(t.list.late_fixes("t0", &t.ctx).is_none(), "t0 isn't late");
}

#[test]
fn s_and_d_open_on_the_cursor_row() {
    let mut t = ui((0..3).map(task).collect(), "b1");
    cursor(&mut t, "t2");
    t.take_intents();
    assert!(t.key(TaskKey::OpenDue));
    assert_eq!(t.list.picker(), Some((Picker::Due, "t2")));
    let due = t.list.picker_choices(&t.ctx).unwrap();
    run_choice(&mut t, &due, "due-today");
    assert!(t.key(TaskKey::OpenSchedule));
    assert_eq!(t.list.picker(), Some((Picker::Schedule, "t2")));
    let schedule = t.list.picker_choices(&t.ctx).unwrap();
    run_choice(&mut t, &schedule, "schedule-tomorrow");
    assert_eq!(
        edits(&mut t),
        vec![
            patch(
                "t2",
                TaskChange {
                    due_on: Some(Some("2026-10-09".into())),
                    due_date: Some(Some(utc(2026, 10, 9, 0))),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t2",
                TaskChange {
                    scheduled_at: Some(Some(utc(2026, 10, 10, 9))),
                    ..TaskChange::default()
                }
            ),
        ]
    );
    assert_eq!(t.list.picker(), None, "Schedule closes on its pick");
}
