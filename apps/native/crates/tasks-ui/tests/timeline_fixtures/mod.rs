//! The Timeline tests' fixtures: a project with a section, its tasks, and a TasksUi on it laid out
//! as a Timeline with a 1120 px track.

#![allow(dead_code)]

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Section, Task, TaskRelation};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::display::{tasks_display_base, TaskLayout};
use moduo_tasks_core::timeline::day_num_of_key;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::Bounds;
use moduo_tasks_ui::intent::TimelineIntent;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksIntent, TasksUi, UiRequest};

/// The track as drawn: right of a 280 px name column.
pub const TRACK: Bounds = Bounds {
    x: 280.0,
    y: 100.0,
    w: 1120.0,
    h: 600.0,
};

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

/// A task due on `due` ("2026-10-12"), or undated.
pub fn task(id: &str, position: &str, due: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: position.into(),
        status: TaskStatus::Todo,
        due_on: due.map(str::to_string),
        ..Task::default()
    }
}

/// A task in the section `s1`.
pub fn in_s1(id: &str, position: &str, due: Option<&str>) -> Task {
    Task {
        section_id: Some(Some("s1".into())),
        ..task(id, position, due)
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

pub fn section(dates: Option<(&str, &str)>) -> Section {
    Section {
        id: "s1".into(),
        workspace_id: "w".into(),
        project_id: "p1".into(),
        name: "Launch".into(),
        position: 1.0,
        starts_on: dates.map(|d| d.0.to_string()),
        ends_on: dates.map(|d| d.1.to_string()),
        created_at: String::new(),
        updated_at: String::new(),
    }
}

pub fn snap(
    tasks: Vec<Task>,
    sections: Vec<Section>,
    relations: Vec<(&str, &str)>,
) -> Arc<Snapshot> {
    let relations = relations
        .into_iter()
        .enumerate()
        .map(|(i, (a, b))| TaskRelation {
            id: format!("r{i}"),
            workspace_id: "w".into(),
            blocker_task_id: a.into(),
            blocked_task_id: b.into(),
            created_at: String::new(),
        })
        .collect();
    Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            tasks: Table::from(tasks),
            buckets: Arc::new(vec![bucket("p1")]),
            sections: Arc::new(sections),
            relations: Arc::new(relations),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

/// Tasks on a Timeline at `place`, the track drawn.
pub fn mount_snap(s: Arc<Snapshot>, place: &str) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(s);
    t.pick(place);
    let mut d = tasks_display_base();
    d.layout = TaskLayout::Timeline;
    t.reply(Reply::Display {
        place: place.into(),
        display: Some(d),
    });
    t.act(|t| t.out.request(UiRequest::DisplayChanged));
    t.act(|t| {
        t.timeline.set_track_rect(TRACK);
        t.timeline.set_track_width(f64::from(TRACK.w), &t.ctx);
    });
    t.take_intents();
    t
}

pub fn mount(tasks: Vec<Task>, place: &str) -> TasksUi {
    mount_snap(snap(tasks, vec![section(None)], vec![]), place)
}

pub fn day(key: &str) -> i64 {
    day_num_of_key(Some(key)).unwrap()
}

/// The Timeline's writes since the last call.
pub fn intents(t: &mut TasksUi) -> Vec<TimelineIntent> {
    t.take_intents()
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Timeline(x) => Some(x),
            _ => None,
        })
        .collect()
}

/// The task rows' keys, in order.
pub fn task_keys(t: &TasksUi) -> Vec<String> {
    t.timeline
        .rows()
        .iter()
        .filter(|r| r.task_id.is_some())
        .map(|r| r.key.clone())
        .collect()
}

/// A click on a row.
pub fn put_cursor(t: &mut TasksUi, key: &str) {
    t.act(|t| t.timeline.click_row(key, &mut t.out));
}
