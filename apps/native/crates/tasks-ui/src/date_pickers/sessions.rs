//! Work sessions and reminders (`SessionsValue`, `ReminderValue`, NT-23): add a session, move one a
//! day on or remove it; add a reminder (a day or an hour before due, or tomorrow at 9:00), remove
//! one, or restore the ones Backlog or Won't do paused once the task is open again. A reminder
//! fires from the server; the app only stores it.

use jiff::Timestamp;
use moduo_contracts::model::{Task, TaskReminder, TaskSession};
use moduo_contracts::task_rows::iso_string;
use moduo_contracts::vocab::{TaskReminderKind, TaskStatusCategory};
use moduo_ui::primitives::{MenuItem, MenuModel};

use super::{at_local, day_after};
use crate::edit::{OnEdit, TaskEdit};
use crate::words::{format_short_date, Clock};

fn act(id: String, label: String, on: &OnEdit, edit: TaskEdit) -> MenuItem {
    let on = on.clone();
    MenuItem::action(id, label).on_select(move |w, cx| on(edit.clone(), w, cx))
}

/// "Add session": later today for an hour, or tomorrow 9:00–10:00.
pub fn add_session_menu(t: &Task, clock: &Clock, on: &OnEdit) -> MenuModel {
    let hour = clock.now.hour() + 1;
    let slot = |day, h: i8| (at_local(day, h, 0, clock), at_local(day, h + 1, 0, clock));
    let mut items = Vec::new();
    for (key, label, (s, e)) in [
        (
            "later-today",
            "Later today",
            slot(day_after(clock, 0), hour),
        ),
        ("tomorrow", "Tomorrow", slot(day_after(clock, 1), 9)),
    ] {
        if let (Some(s), Some(e)) = (s, e) {
            items.push(act(
                format!("session-add-{key}"),
                label.into(),
                on,
                TaskEdit::AddSession {
                    id: t.id.clone(),
                    starts_at: s,
                    ends_at: e,
                },
            ));
        }
    }
    MenuModel::new(items)
}

/// The same wall-clock time a number of days on, in the clock's zone (a DST day keeps the hour).
fn shifted(iso: &str, days: i64, clock: &Clock) -> Option<String> {
    let z = iso
        .parse::<Timestamp>()
        .ok()?
        .to_zoned_datetime(clock.now.time_zone().clone());
    let moved = z.checked_add(jiff::Span::new().days(days)).ok()?;
    Some(iso_string(moved.timestamp()))
}

/// One session's menu: a day later, or remove.
pub fn session_menu(s: &TaskSession, clock: &Clock, on: &OnEdit) -> MenuModel {
    let mut items = Vec::new();
    if let (Some(a), Some(b)) = (
        shifted(&s.starts_at, 1, clock),
        shifted(&s.ends_at, 1, clock),
    ) {
        items.push(act(
            format!("session-{}-tomorrow", s.id),
            "Move a day later".into(),
            on,
            TaskEdit::UpdateSession {
                session_id: s.id.clone(),
                starts_at: a,
                ends_at: b,
            },
        ));
    }
    items.push(
        act(
            format!("session-{}-remove", s.id),
            "Remove".into(),
            on,
            TaskEdit::RemoveSession {
                session_id: s.id.clone(),
            },
        )
        .destructive(),
    );
    MenuModel::new(items)
}

/// "1 day before due" · "Oct 14, 3:00 PM".
pub fn reminder_label(r: &TaskReminder, clock: &Clock) -> String {
    match r.kind {
        TaskReminderKind::DayBefore => "1 day before due".into(),
        TaskReminderKind::HourBefore => "1 hour before due".into(),
        TaskReminderKind::At => {
            r.at.as_deref()
                .map(|a| format_short_date(a, clock))
                .unwrap_or_default()
        }
    }
}

/// Paused by Backlog or Won't do, and not fired.
pub fn is_paused(r: &TaskReminder) -> bool {
    r.suspended_at.is_some() && r.fired_at.is_none()
}

pub fn reminder_menu(t: &Task, mine: &[TaskReminder], clock: &Clock, on: &OnEdit) -> MenuModel {
    let mut items: Vec<MenuItem> = mine
        .iter()
        .map(|r| {
            let label = format!(
                "Remove {}{}",
                reminder_label(r, clock),
                if is_paused(r) { " · Paused" } else { "" }
            );
            act(
                format!("reminder-{}-remove", r.id),
                label,
                on,
                TaskEdit::RemoveReminder {
                    reminder_id: r.id.clone(),
                },
            )
        })
        .collect();
    let open = matches!(
        t.category(),
        TaskStatusCategory::Todo | TaskStatusCategory::InProgress
    );
    // A paused one at a set time that has gone by can't come back: no Restore for it.
    let now = clock.now.timestamp();
    let paused = mine
        .iter()
        .filter(|r| is_paused(r) && !passed_at(r, now))
        .count();
    if open && paused > 0 {
        let label = if paused == 1 {
            "Restore the reminder".to_string()
        } else {
            format!("Restore {paused} reminders")
        };
        items.push(act(
            "reminder-restore".into(),
            label,
            on,
            TaskEdit::RestoreReminders { id: t.id.clone() },
        ));
    }
    if !items.is_empty() {
        items.push(MenuItem::separator());
    }
    let has = |k: TaskReminderKind| mine.iter().any(|r| r.kind == k);
    // Before due needs a due date to fire: without one, said under the choices.
    let has_due = t.due_on.is_some() || t.due_date.is_some();
    for (kind, key, label) in [
        (
            TaskReminderKind::HourBefore,
            "hour_before",
            "1 hour before due",
        ),
        (
            TaskReminderKind::DayBefore,
            "day_before",
            "1 day before due",
        ),
    ] {
        if !has(kind) {
            // Kept pickable without a due date (the block's contract adds one so); the line
            // below says it waits for one.
            items.push(act(
                format!("reminder-{key}"),
                label.into(),
                on,
                TaskEdit::AddReminder {
                    id: t.id.clone(),
                    kind,
                    at: None,
                },
            ));
        }
    }
    if !has_due {
        items.push(MenuItem::label("Set a due date to remind before it."));
    }
    if let Some(at) = at_local(day_after(clock, 1), 9, 0, clock) {
        items.push(act(
            "reminder-at-tomorrow".into(),
            "Tomorrow, 9:00".into(),
            on,
            TaskEdit::AddReminder {
                id: t.id.clone(),
                kind: TaskReminderKind::At,
                at: Some(at),
            },
        ));
    }
    MenuModel::new(items)
}

fn passed_at(r: &TaskReminder, now: Timestamp) -> bool {
    r.kind == TaskReminderKind::At
        && r.at
            .as_deref()
            .and_then(|a| a.parse::<Timestamp>().ok())
            .is_some_and(|at| at <= now)
}
