//! The List tests' fixtures: buckets, tasks, a snapshot, the fixed clock and a TasksUi on a place.

#![allow(dead_code)]

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::ListState;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksIntent, TasksUi};

pub fn bucket(id: &str, name: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
        is_system: false,
        group: None,
        position: "a".into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

/// The signed-in person's Inbox (`inbox-b`).
pub fn inbox_bucket() -> Bucket {
    let mut b = bucket("inbox-b", "Inbox");
    b.is_system = true;
    b
}

/// `t<i>` in `b1`, at position `i`.
pub fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task number {i}"),
        position: format!("{i:010}"),
        ..Task::default()
    }
}

/// A task with this id, title and bucket.
pub fn named(id: &str, title: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: bucket.into(),
        title: title.into(),
        position: id.into(),
        ..Task::default()
    }
}

pub fn status(id: &str, project: &str, category: TaskStatusCategory, name: &str) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some(project.into()),
        category,
        name: name.into(),
        position: 0.0,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

/// Marks a task Done.
pub fn done(mut t: Task) -> Task {
    t.status = TaskStatus::Done;
    t.status_category = Some(TaskStatusCategory::Done);
    t
}

pub fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

/// `YYYY-MM-DD` at midnight UTC as the store keeps a timestamp.
pub fn day(y: i16, m: i8, d: i8) -> String {
    date(y, m, d)
        .at(0, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .to_string()
}

/// A loaded snapshot with `b1` (Acme rebrand), `b2` (Ops) and the Inbox.
pub fn snapshot(tasks: Vec<Task>) -> Snapshot {
    Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Table::from(tasks),
        buckets: Arc::new(vec![
            inbox_bucket(),
            bucket("b1", "Acme rebrand"),
            bucket("b2", "Ops"),
        ]),
        ..Snapshot::default()
    }
    .indexed()
}

/// A TasksUi on `place` with this snapshot, its start-up intents taken.
pub fn ui_with(snap: Snapshot, place: &str) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(snap.indexed()));
    t.pick(place);
    // What the pick asked between views (a view's Filter handed over) settles first.
    t.flush();
    t.take_intents();
    t
}

/// A TasksUi on `place` with these tasks.
pub fn ui(tasks: Vec<Task>, place: &str) -> TasksUi {
    ui_with(snapshot(tasks), place)
}

/// The List's rows in order.
pub fn rows(t: &TasksUi) -> Vec<String> {
    t.list.order()
}

/// Puts the cursor on a row (a plain click).
pub fn cursor(t: &mut TasksUi, id: &str) {
    t.act(|t| t.select(Some(id.to_string())));
}

/// Runs a List method with the views' context and outbox, then flushes.
pub fn list(
    t: &mut TasksUi,
    f: impl FnOnce(&mut ListState, &moduo_tasks_ui::Ctx, &mut moduo_tasks_ui::Out),
) {
    t.act(|t| f(&mut t.list, &t.ctx, &mut t.out));
}

/// Picks the row `id` of a menu, as the drawing does on select, then flushes.
pub fn run_choice(t: &mut TasksUi, c: &moduo_tasks_ui::choices::Choices, id: &str) {
    let pick = c
        .find(id)
        .unwrap_or_else(|| panic!("no row {id}: {:?}", c.labels()))
        .pick
        .clone()
        .expect("the row picks");
    t.act(|t| pick.run(t));
}

/// Like `run_choice`, but a disabled row does nothing (as the drawn menu): answers whether it ran.
pub fn choose(t: &mut TasksUi, c: &moduo_tasks_ui::choices::Choices, id: &str) -> bool {
    let row = c
        .find(id)
        .unwrap_or_else(|| panic!("no row {id}: {:?}", c.labels()));
    if row.disabled {
        return false;
    }
    let pick = row.pick.clone().expect("the row picks");
    t.act(|t| pick.run(t));
    true
}

/// A plain press on a row (the drawing's click).
pub fn click(t: &mut TasksUi, id: &str) {
    let id = id.to_string();
    list(t, |l, ctx, out| {
        l.click(&id, moduo_tasks_core::selection::PLAIN_SELECT, ctx, out)
    });
}

/// Types at the end of the title being edited.
pub fn type_title(t: &mut TasksUi, text: &str) {
    let (_, draft) = t.list.editing.as_mut().expect("a title is being edited");
    let next = format!("{}{text}", draft.text);
    draft.replace_text(next);
}

/// The intents since the last call, as debug strings (for loose matching).
pub fn said(t: &mut TasksUi) -> Vec<TasksIntent> {
    t.take_intents()
}
