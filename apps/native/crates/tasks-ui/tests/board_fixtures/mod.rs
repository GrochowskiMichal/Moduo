//! The Board tests' fixtures: a project with four statuses, its cards, and a TasksUi on it.

#![allow(dead_code)]

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::display::{tasks_display_base, BoardLanes, TaskLayout};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksUi, UiRequest};

pub fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Website".into(),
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

pub fn status(id: &str, category: TaskStatusCategory, name: &str) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position: 0.0,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

pub fn statuses() -> Vec<ProjectStatus> {
    use TaskStatusCategory::*;
    vec![
        status("s-backlog", Backlog, "Backlog"),
        status("s-todo", Todo, "To do"),
        status("s-doing", InProgress, "Doing"),
        status("s-done", Done, "Done"),
    ]
}

pub fn card(id: &str, position: &str, status_id: &str) -> Task {
    let (status, category) = match status_id {
        "s-backlog" => (TaskStatus::Todo, TaskStatusCategory::Backlog),
        "s-doing" => (TaskStatus::InProgress, TaskStatusCategory::InProgress),
        "s-done" => (TaskStatus::Done, TaskStatusCategory::Done),
        _ => (TaskStatus::Todo, TaskStatusCategory::Todo),
    };
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Card {id}"),
        position: position.into(),
        status,
        status_id: Some(status_id.into()),
        status_category: Some(category),
        ..Task::default()
    }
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

pub fn snap(tasks: Vec<Task>) -> Arc<Snapshot> {
    Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            tasks: Table::from(tasks),
            buckets: Arc::new(vec![bucket("p1")]),
            statuses: Arc::new(statuses()),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

/// The place's Display as a Board, with these lanes (what the List's Display menu sets).
pub fn board_layout(t: &mut TasksUi, lanes: BoardLanes) {
    let mut d = tasks_display_base();
    d.layout = TaskLayout::Board;
    d.board_lanes = lanes;
    let place = t.place().to_string();
    t.reply(Reply::Display {
        place,
        display: Some(d),
    });
    t.act(|t| t.out.request(UiRequest::DisplayChanged));
}

pub fn mount(tasks: Vec<Task>) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(snap(tasks));
    t.pick("p1");
    board_layout(&mut t, BoardLanes::None);
    t.take_intents();
    t
}

pub fn column<'a>(t: &'a TasksUi, key: &str) -> &'a moduo_tasks_core::board::BoardColumn {
    t.board
        .columns()
        .iter()
        .find(|c| c.key == key)
        .unwrap_or_else(|| panic!("a column {key}"))
}

pub fn click(t: &mut TasksUi, id: &str) {
    t.act(|t| {
        let (ctx, out) = (&t.ctx, &mut t.out);
        t.board.press_card(id, (0.0, 0.0), ctx);
        t.board.select(id, ctx, out);
    });
}
