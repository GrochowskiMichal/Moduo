//! Shared fixtures for the detail pane's, the full page's and the project panel's tests.
#![allow(dead_code)]

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::choices::Choices;
use moduo_tasks_ui::detail::DetailMenu;
use moduo_tasks_ui::edit::TaskEdit;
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

pub fn snapshot(tasks: Vec<Task>) -> Snapshot {
    Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Table::from(tasks),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
    }
    .indexed()
}

/// Fri 9 Oct 2026, 12:00 UTC.
pub fn clock() -> Clock {
    clock_at(2026, 10, 9, 12)
}

pub fn clock_at(y: i16, m: i8, d: i8, h: i8) -> Clock {
    Clock {
        now: date(y, m, d)
            .at(h, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

pub fn utc(y: i16, m: i8, d: i8, hh: i8) -> String {
    date(y, m, d)
        .at(hh, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

/// Tasks for workspace "w" on this snapshot, opened on the project "b1".
pub fn mount(s: Snapshot) -> TasksUi {
    mount_with(s, clock())
}

pub fn mount_with(s: Snapshot, clock: Clock) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock);
    t.set_snapshot(Arc::new(s.indexed()));
    t.act(|_| {});
    t.take_intents();
    t
}

/// The pane opens on a task (a click on its row).
pub fn open(t: &mut TasksUi, id: &str) {
    let id = id.to_string();
    t.act(|t| t.select(Some(id)));
}

/// The task edits sent since the last call.
pub fn edits(t: &mut TasksUi) -> Vec<TaskEdit> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Edit(e) => Some(e),
            _ => None,
        })
        .collect()
}

/// The pane's menu.
pub fn menu(t: &TasksUi, which: DetailMenu) -> Choices {
    t.detail.menu(&which, &t.ctx)
}

/// Opens the menu and picks the row (the click a person makes).
pub fn pick(t: &mut TasksUi, which: DetailMenu, item: &str) {
    let m = menu(t, which.clone());
    let row = m
        .find(item)
        .unwrap_or_else(|| panic!("{which:?} has no {item}: {:?}", m.labels()));
    let p = row.pick.clone().expect("a pick");
    t.act(|t| p.run(t));
}

/// The top's value label, as the drawing names it.
pub fn label(t: &TasksUi, id: &str) -> Option<String> {
    let top = t.detail.top(&t.ctx)?;
    top.value(id)
        .map(|v| v.label.clone())
        .or_else(|| top.crumb(id).map(|c| c.label.clone()))
}
