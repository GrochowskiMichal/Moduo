//! NV-8 contract (AC6): the rail as React draws it (`bucket-rail.tsx` :464-736): Inbox, Focus,
//! Upcoming and My tasks, the hairline with its ⋯, All, Views, the loose projects, each area with
//! its open count, the quiet "+ New project" row, and the footer with Archived and Recently
//! deleted. Templates and "Import tasks…" live in the hairline's ⋯ (`SidebarHairline` :749-880).
//!
//! The traps: saved views are rail rows (`ViewRow`), never buttons; New project is a quiet row.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Area, Bucket, Task, TaskQueueEntry};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{RailIntent, TasksIntent, ViewIntent};
use moduo_tasks_ui::rail::{area_key, hairline_menu, RailModel};
use moduo_tasks_ui::saved_views::view_menu;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::TasksUi;
use moduo_ui::rune::TextEdit;
use serde_json::{json, Value};

fn bucket(id: &str, name: &str, area: Option<&str>) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
        is_system: id == "inbox",
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: Some(area.map(str::to_string)),
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn area(id: &str, name: &str, position: f64) -> Area {
    Area {
        id: id.into(),
        workspace_id: "w".into(),
        name: name.into(),
        color: None,
        position,
        shared: true,
        created_by: None,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn task(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: bucket.into(),
        title: id.into(),
        position: id.into(),
        ..Task::default()
    }
}

fn queued(task: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("q-{task}"),
        workspace_id: "w".into(),
        user_id: "u1".into(),
        task_id: task.into(),
        position: task.into(),
        queued_at: String::new(),
        updated_at: String::new(),
    }
}

fn view_row(id: &str, name: &str) -> Value {
    json!({
        "id": id, "workspace_id": "w", "owner_id": "u1", "name": name, "scope": "all",
        "project_id": null, "filters": [], "display": {}, "shared": false, "position": 1,
        "seed": null, "created_at": "2026-10-01T00:00:00Z", "updated_at": "2026-10-01T00:00:00Z",
        "deleted_at": null,
    })
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

/// Inbox (1 open), a loose project, and two areas: Product (Website 2 open, Mobile 1, drifted)
/// and Personal (Side project, nothing open). One task is lined up in Focus.
fn snapshot(views: Vec<Value>) -> Arc<Snapshot> {
    let mut drifted = task("t5", "mobile");
    drifted.scheduled_at = Some("2020-01-01T09:00:00Z".into());
    let mut done = task("t6", "web");
    done.status = moduo_contracts::vocab::TaskStatus::Done;
    Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            buckets: Arc::new(vec![
                bucket("inbox", "Inbox", None),
                bucket("loose", "Loose", None),
                Bucket {
                    position: "a-web".into(),
                    ..bucket("web", "Website", Some("a1"))
                },
                bucket("mobile", "Mobile app", Some("a1")),
                bucket("side", "Side project", Some("a2")),
            ]),
            areas: Arc::new(vec![
                area("a1", "Product", 1.0),
                area("a2", "Personal", 2.0),
            ]),
            tasks: Table::from(vec![
                task("t1", "inbox"),
                task("t2", "web"),
                task("t3", "web"),
                task("t4", "loose"),
                drifted,
                done,
            ]),
            queue: Arc::new(vec![queued("t2")]),
            views: Arc::new(views),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

fn mount(views: Vec<Value>) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(snapshot(views));
    t.act(|t| t.pick("all"));
    t.take_intents();
    t
}

fn pick(t: &mut TasksUi, choices: &moduo_tasks_ui::choices::Choices, id: &str) {
    let p = choices
        .find(id)
        .unwrap_or_else(|| panic!("{id} is in the menu"))
        .pick
        .clone()
        .expect("it does something");
    t.act(|t| p.run(t));
}

#[test]
fn the_model_counts_focus_all_areas_and_drift() {
    let m = RailModel::of(&snapshot(vec![]), clock().now.timestamp());
    assert_eq!(m.inbox_open, 1);
    assert_eq!(m.focus_open, 1, "Focus counts my open lined-up tasks");
    assert_eq!(m.all_open, 4, "All counts the open tasks outside the Inbox");
    let product = m.areas.iter().find(|a| a.id == "a1").unwrap();
    assert_eq!(
        product.open, 3,
        "an area's header counts its projects' open tasks"
    );
    let mobile = product.projects.iter().find(|p| p.id == "mobile").unwrap();
    assert_eq!(mobile.drift, 1, "a project knows its drifted tasks");
}

#[test]
fn the_rail_runs_in_reacts_order() {
    let t = mount(vec![view_row("v1", "Website board")]);
    let m = &t.rail.model;
    let loose: Vec<&str> = m.loose.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(loose, ["loose"], "the Inbox is a place, not a project row");
    let areas: Vec<&str> = m.areas.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(areas, ["a1", "a2"]);
    let product: Vec<&str> = m.areas[0].projects.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(product, ["web", "mobile"]);
    let rows = t.views.rows(&t.ctx);
    assert_eq!(rows.len(), 1, "a saved view is a rail row");
    assert!(
        t.views.has_views(&t.ctx),
        "the Views group shows once there's a view"
    );
}

#[test]
fn the_hairline_menu_holds_templates_import_and_new() {
    let mut t = mount(vec![]);
    assert!(
        !t.views.has_views(&t.ctx),
        "no Views header before the first view"
    );
    let menu = hairline_menu(&t);
    for item in [
        "rail-menu-new-project",
        "rail-menu-new-area",
        "rail-new-view",
        "rail-import",
        "rail-wontdo",
        "rail-templates",
        "rail-show-me-around",
    ] {
        assert!(menu.find(item).is_some(), "{item} is in the ⋯ menu");
    }
    pick(&mut t, &menu, "rail-templates");
    assert_eq!(t.selection(), "templates");

    let menu = hairline_menu(&t);
    // "Import tasks…" opens the import dialog inside Tasks (it reads the past runs).
    pick(&mut t, &menu, "rail-import");
    assert!(t.import.open, "the import dialog opens");
    t.take_intents();

    pick(&mut t, &menu, "rail-new-view");
    assert_eq!(
        t.take_intents().last(),
        Some(&TasksIntent::Rail(RailIntent::NewView))
    );
    assert!(
        t.views.naming.is_some(),
        "the name field opens under the views"
    );
    assert_eq!(t.take_focus().as_deref(), Some("views-name"));
}

#[test]
fn a_reader_gets_no_writes_in_the_hairline_menu() {
    let mut t = mount(vec![]);
    t.set_can_edit(false);
    let menu = hairline_menu(&t);
    assert_eq!(
        menu.labels(),
        ["New view", "Won’t do", "Templates", "Show me around"]
    );
}

#[test]
fn footer_and_new_project_row() {
    let mut t = mount(vec![]);
    t.act(|t| t.rail.pick("trash", &mut t.out));
    assert_eq!(t.selection(), "trash");

    t.act(|t| t.rail.start_new_project(&t.ctx, &mut t.out));
    assert_eq!(t.take_focus().as_deref(), Some("rail-new-project-field"));
    t.rail.creating.as_mut().unwrap().edit = TextEdit::new("Launch");
    t.act(|t| t.rail.commit_new(&t.ctx, &mut t.out));
    assert_eq!(
        t.take_intents().last(),
        Some(&TasksIntent::Rail(RailIntent::CreateProject {
            name: "Launch".into()
        }))
    );
    assert!(t.rail.creating.is_none());

    // A blank name, or Esc, creates nothing.
    t.act(|t| t.rail.start_new_area(&t.ctx, &mut t.out));
    t.act(|t| t.rail.commit_new(&t.ctx, &mut t.out));
    t.act(|t| t.rail.start_new_area(&t.ctx, &mut t.out));
    t.rail.cancel_new();
    assert!(t.take_intents().is_empty());

    // Archived opens and closes under the rows.
    t.rail.toggle_archived();
    assert!(t.rail.archived_open);
}

#[test]
fn an_area_folds_away_its_projects() {
    let mut t = mount(vec![]);
    assert!(!t.rail.is_collapsed(&area_key("a1")));
    t.rail.toggle(&area_key("a1"));
    assert!(t.rail.is_collapsed(&area_key("a1")));
    assert!(
        !t.rail.is_collapsed(&area_key("a2")),
        "other areas stay open"
    );
    t.rail.toggle(&area_key("a1"));
    assert!(!t.rail.is_collapsed(&area_key("a1")));
}

#[test]
fn an_area_renames_in_place() {
    let mut t = mount(vec![]);
    let menu = moduo_tasks_ui::rail::area_menu(&t, "a1");
    pick(&mut t, &menu, "rail-area-a1-rename");
    let r = t
        .rail
        .renaming
        .as_mut()
        .expect("the header turns into a field");
    assert_eq!(r.edit.text, "Product");
    r.edit = TextEdit::new("Products");
    t.act(|t| t.rail.commit_rename(&t.ctx, &mut t.out));
    assert_eq!(
        t.take_intents().last(),
        Some(&TasksIntent::Rail(RailIntent::RenameArea {
            id: "a1".into(),
            name: "Products".into()
        }))
    );
}

#[test]
fn a_saved_view_is_a_rail_row_with_a_menu() {
    let mut t = mount(vec![view_row("v1", "Website board")]);
    let row = t.views.rows(&t.ctx).remove(0);
    assert!(row.mine && row.first && row.last);
    t.act(|t| t.views.open(&row.selection, &t.ctx, &mut t.out));
    assert_eq!(t.selection(), "view:v1");
    assert_eq!(t.place(), "all", "a view shows its place");
    assert!(t.views.rows(&t.ctx)[0].current);

    let menu = view_menu(&row);
    assert_eq!(
        menu.labels(),
        ["Rename", "Move up", "Move down", "Delete view"]
    );
    assert!(
        menu.find("view-v1-up").unwrap().disabled,
        "the only view moves nowhere"
    );
    pick(&mut t, &menu, "view-v1-delete");
    assert_eq!(
        t.take_intents().last(),
        Some(&TasksIntent::View(ViewIntent::Delete { id: "v1".into() }))
    );
}

#[test]
fn a_task_dropped_on_the_rail() {
    let mut t = mount(vec![]);
    let took = {
        let mut took = false;
        t.act(|t| took = t.rail.drop_task("web", "t4", &t.ctx, &mut t.out));
        took
    };
    assert!(took);
    assert!(matches!(
        t.take_intents().last(),
        Some(TasksIntent::RailDrop(_))
    ));
    let mut took = true;
    t.act(|t| took = t.rail.drop_task("upcoming", "t4", &t.ctx, &mut t.out));
    assert!(!took, "Upcoming is no drop zone");
    t.act(|t| took = t.rail.drop_task("inbox", "t4", &t.ctx, &mut t.out));
    assert!(
        took && t.take_intents().is_empty(),
        "the Inbox swallows a drop"
    );
}

#[test]
fn show_me_around_reopens_the_welcome_at_its_first_highlight() {
    let mut t = mount(vec![]);
    let menu = hairline_menu(&t);
    assert_eq!(
        menu.find("rail-show-me-around").map(|c| c.label.as_str()),
        Some("Show me around")
    );
    pick(&mut t, &menu, "rail-show-me-around");
    assert!(t.dialogs.welcome.open, "the first-visit modal opens");
    assert_eq!(t.dialogs.welcome.index, 0);
}
