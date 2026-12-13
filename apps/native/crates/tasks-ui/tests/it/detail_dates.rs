//! The pane's half of dates and sessions (old `tests/dates.rs` and `tests/sessions.rs`, NT-22 and
//! NT-23): due day and time, the scheduled time and the estimate save; clearing a date saves
//! "nothing set", never today; work sessions and reminders are added, changed and removed.

use crate::detail_support;

use std::sync::Arc;

use detail_support::*;
use moduo_contracts::model::{TaskReminder, TaskSession};
use moduo_contracts::vocab::TaskReminderKind;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_ui::detail::DetailMenu;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::TasksUi;

fn patch(id: &str, change: TaskChange) -> TaskEdit {
    TaskEdit::Patch {
        id: id.into(),
        change,
    }
}

fn session(id: &str, task: &str) -> TaskSession {
    TaskSession {
        id: id.into(),
        workspace_id: "w".into(),
        task_id: task.into(),
        user_id: Some("u1".into()),
        starts_at: utc(2026, 10, 9, 15),
        ends_at: utc(2026, 10, 9, 16),
        updated_at: String::new(),
    }
}

fn reminder(id: &str, kind: TaskReminderKind, paused: bool) -> TaskReminder {
    TaskReminder {
        id: id.into(),
        workspace_id: "w".into(),
        task_id: "t1".into(),
        user_id: "u1".into(),
        kind,
        at: None,
        fired_at: None,
        suspended_at: paused.then(|| utc(2026, 10, 8, 0)),
        updated_at: String::new(),
    }
}

fn pane_with(sessions: Vec<TaskSession>, reminders: Vec<TaskReminder>) -> TasksUi {
    let mut s = snapshot((0..3).map(task).collect());
    s.sessions = Arc::new(sessions);
    s.reminders = Arc::new(reminders);
    let mut t = mount(s);
    open(&mut t, "t1");
    t.take_intents();
    t
}

#[test]
fn due_day_due_time_schedule_and_estimate_each_save() {
    // The time picker shows once the task has a due day; the clock reads Fri 9 Oct 2026, 12:00 UTC.
    let mut tasks: Vec<_> = (0..3).map(task).collect();
    tasks[1].due_date = Some(utc(2026, 10, 12, 0));
    let mut t = mount(snapshot(tasks));
    open(&mut t, "t1");
    t.take_intents();
    pick(&mut t, DetailMenu::Due, "due-tomorrow");
    pick(&mut t, DetailMenu::DueTime, "due-time-17:00");
    pick(&mut t, DetailMenu::AddScheduled, "schedule-tomorrow");
    pick(&mut t, DetailMenu::AddEstimate, "estimate-60");
    assert_eq!(
        edits(&mut t),
        vec![
            patch(
                "t1",
                TaskChange {
                    due_on: Some(Some("2026-10-10".into())),
                    due_date: Some(Some(utc(2026, 10, 10, 0))),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t1",
                TaskChange {
                    due_time: Some(Some("17:00".into())),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t1",
                TaskChange {
                    scheduled_at: Some(Some(utc(2026, 10, 10, 9))),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t1",
                TaskChange {
                    estimate_minutes: Some(Some(60)),
                    ..TaskChange::default()
                }
            ),
        ]
    );
}

#[test]
fn clearing_a_date_saves_nothing_set_not_today() {
    let mut t1 = task(1);
    t1.due_on = Some("2026-10-12".into());
    t1.due_date = Some(utc(2026, 10, 12, 0));
    t1.due_time = Some("09:00".into());
    let mut t = mount(snapshot(vec![task(0), t1]));
    open(&mut t, "t1");
    t.take_intents();
    pick(&mut t, DetailMenu::Due, "due-none");
    assert_eq!(
        edits(&mut t),
        vec![patch(
            "t1",
            TaskChange {
                due_on: Some(None),
                due_date: Some(None),
                due_time: Some(None),
                ..TaskChange::default()
            }
        )]
    );
}

#[test]
fn add_change_and_remove_a_session() {
    let mut t = pane_with(vec![session("s1", "t1")], vec![]);
    pick(&mut t, DetailMenu::AddSession, "session-add-tomorrow");
    pick(
        &mut t,
        DetailMenu::Session("s1".into()),
        "session-s1-tomorrow",
    );
    pick(
        &mut t,
        DetailMenu::Session("s1".into()),
        "session-s1-remove",
    );
    assert_eq!(
        edits(&mut t),
        vec![
            TaskEdit::AddSession {
                id: "t1".into(),
                starts_at: utc(2026, 10, 10, 9),
                ends_at: utc(2026, 10, 10, 10)
            },
            TaskEdit::UpdateSession {
                session_id: "s1".into(),
                starts_at: utc(2026, 10, 10, 15),
                ends_at: utc(2026, 10, 10, 16)
            },
            TaskEdit::RemoveSession {
                session_id: "s1".into()
            },
        ]
    );
}

#[test]
fn add_and_remove_a_reminder() {
    let mut t = pane_with(
        vec![],
        vec![reminder("r1", TaskReminderKind::HourBefore, false)],
    );
    pick(&mut t, DetailMenu::Reminder, "reminder-day_before");
    pick(&mut t, DetailMenu::Reminder, "reminder-r1-remove");
    assert_eq!(
        edits(&mut t),
        vec![
            TaskEdit::AddReminder {
                id: "t1".into(),
                kind: TaskReminderKind::DayBefore,
                at: None
            },
            TaskEdit::RemoveReminder {
                reminder_id: "r1".into()
            },
        ]
    );
}

#[test]
fn paused_reminders_offer_to_restore() {
    let mut t = pane_with(
        vec![],
        vec![reminder("r2", TaskReminderKind::DayBefore, true)],
    );
    pick(&mut t, DetailMenu::Reminder, "reminder-restore");
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::RestoreReminders { id: "t1".into() }]
    );
}

#[test]
fn a_first_reminder_is_added_from_the_add_property_line() {
    let mut t = pane_with(vec![], vec![]);
    pick(&mut t, DetailMenu::AddReminder, "reminder-at-tomorrow");
    assert_eq!(
        edits(&mut t),
        vec![TaskEdit::AddReminder {
            id: "t1".into(),
            kind: TaskReminderKind::At,
            at: Some(utc(2026, 10, 10, 9))
        }]
    );
}

#[test]
fn scheduled_shows_one_session_with_its_time_and_length_and_counts_the_rest() {
    // `SessionsValue`: the next session not ended ("Today, …:00 PM · 1h"), "+1" for the other.
    let mut later = session("s2", "t1");
    later.starts_at = utc(2026, 10, 12, 9);
    later.ends_at = utc(2026, 10, 12, 11);
    let t = pane_with(vec![later, session("s1", "t1")], vec![]);
    let top = t.detail.top(&t.ctx).expect("the pane's facts");
    let row = top
        .rows
        .iter()
        .find(|r| r.name == "Scheduled")
        .expect("a Scheduled row");
    let shown: Vec<&str> = row.values.iter().map(|v| v.shown.as_str()).collect();
    assert_eq!(shown.len(), 2, "{shown:?}");
    assert!(
        shown[0].starts_with("Today, ") && shown[0].ends_with(" · 1h"),
        "{shown:?}"
    );
    assert_eq!(shown[1], "+1");
    assert_eq!(row.values[0].menu, Some(DetailMenu::Scheduled));
}

#[test]
fn the_scheduled_menu_moves_removes_and_adds_sessions() {
    let mut t = pane_with(vec![session("s1", "t1")], vec![]);
    pick(&mut t, DetailMenu::Scheduled, "session-s1-tomorrow");
    pick(&mut t, DetailMenu::Scheduled, "session-s1-remove");
    pick(&mut t, DetailMenu::Scheduled, "session-add-tomorrow");
    assert_eq!(
        edits(&mut t),
        vec![
            TaskEdit::UpdateSession {
                session_id: "s1".into(),
                starts_at: utc(2026, 10, 10, 15),
                ends_at: utc(2026, 10, 10, 16)
            },
            TaskEdit::RemoveSession {
                session_id: "s1".into()
            },
            TaskEdit::AddSession {
                id: "t1".into(),
                starts_at: utc(2026, 10, 10, 9),
                ends_at: utc(2026, 10, 10, 10)
            },
        ]
    );
}
