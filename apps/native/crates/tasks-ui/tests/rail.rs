//! NV-8 contract (AC6): the rail as React draws it (`bucket-rail.tsx` :464-736): Inbox, Focus,
//! Upcoming and My tasks, the hairline with its ⋯, All, Views, the loose projects, each area with its
//! open count, the quiet "+ New project" row, and the footer with Archived and Recently deleted.
//! Templates and "Import tasks…" live in the hairline's ⋯ (`SidebarHairline` :749-880).
//!
//! The traps: saved views are rail rows (`ViewRow`), never buttons; New project is a quiet row.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::{Area, Bucket, Task, TaskQueueEntry};
use moduo_tasks_core::views::{task_view_from_row, TaskView};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::rail::RailModel;
use moduo_tasks_ui::rail_view::{RailIntent, RailView};
use moduo_tasks_ui::saved_views::{SavedViews, ViewIntent};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Context, Entity, TestAppContext, Window,
};
use serde_json::json;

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

fn view(id: &str, name: &str) -> TaskView {
    task_view_from_row(&json!({
        "id": id, "workspace_id": "w", "owner_id": "u1", "name": name, "scope": "all",
        "project_id": null, "filters": [], "display": {}, "shared": false, "position": 1,
        "seed": null, "created_at": "2026-10-01T00:00:00Z", "updated_at": "2026-10-01T00:00:00Z",
        "deleted_at": null,
    }))
    .unwrap()
}

/// Inbox (1 open), a loose project, and two areas: Product (Website 2 open, Mobile 1, drifted)
/// and Personal (Side project, nothing open). One task is lined up in Focus.
fn snapshot() -> Arc<Snapshot> {
    let mut drifted = task("t5", "mobile");
    drifted.scheduled_at = Some("2020-01-01T09:00:00Z".into());
    let mut done = task("t6", "web");
    done.status = moduo_contracts::vocab::TaskStatus::Done;
    Arc::new(Snapshot {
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
        tasks: Arc::new(vec![
            task("t1", "inbox"),
            task("t2", "web"),
            task("t3", "web"),
            task("t4", "loose"),
            drifted,
            done,
        ]),
        queue: Arc::new(vec![queued("t2")]),
        ..Snapshot::default()
    })
}

#[test]
fn the_model_counts_focus_all_areas_and_drift() {
    let m = RailModel::of(&snapshot());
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

struct Host {
    rail: Entity<RailView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(256.)).h(px(1000.)).child(self.rail.clone())
    }
}

type Seen = Rc<RefCell<Vec<RailIntent>>>;
type Picks = Rc<RefCell<Vec<String>>>;

fn mount(
    cx: &mut TestAppContext,
    views: Vec<TaskView>,
) -> (
    AnyWindowHandle,
    Entity<RailView>,
    Entity<SavedViews>,
    Seen,
    Picks,
) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let saved = cx.new(|_| SavedViews::new(views, Some("u1".into())));
        let rail = cx.new(|_| RailView::new(snap, "all"));
        rail.update(cx, |r, cx| r.set_saved_views(Some(saved), cx));
        Host { rail }
    });
    let host = window.root(cx).unwrap();
    let rail = cx.update(|cx| host.read(cx).rail.clone());
    let saved = cx.update(|cx| {
        rail.read(cx)
            .saved_views()
            .cloned()
            .expect("the views slot")
    });
    let (seen, picks): (Seen, Picks) = (Rc::default(), Rc::default());
    let (s, p) = (seen.clone(), picks.clone());
    rail.update(cx, |r, _| {
        r.on_intent(move |i, _, _| s.borrow_mut().push(i));
        r.on_pick(move |place, _, _| p.borrow_mut().push(place.to_string()));
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), rail, saved, seen, picks)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

fn top(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> f32 {
    let key = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        let b = w
            .try_find(key)
            .unwrap_or_else(|| panic!("{id} is drawn"))
            .bounds();
        f32::from(b.origin.y)
    })
    .unwrap()
}

#[gpui::test]
fn the_rail_runs_in_reacts_order(cx: &mut TestAppContext) {
    let (h, ..) = mount(cx, vec![view("v1", "Website board")]);
    let order = [
        "rail-inbox",
        "rail-today",
        "rail-upcoming",
        "rail-mine",
        "rail-hairline",
        "rail-all",
        "views",
        "view-v1",
        "rail-loose",
        "rail-area-a1",
        "rail-web",
        "rail-mobile",
        "rail-area-a2",
        "rail-side",
        "rail-new-project",
    ];
    let tops: Vec<f32> = order.iter().map(|id| top(cx, h, id)).collect();
    for (i, pair) in tops.windows(2).enumerate() {
        assert!(
            pair[0] < pair[1],
            "{} sits above {} ({} vs {})",
            order[i],
            order[i + 1],
            pair[0],
            pair[1]
        );
    }
    // The footer is pinned under the rows; its items are icon buttons named for what they open.
    assert!(top(cx, h, "rail-archived") > top(cx, h, "rail-new-project"));
    assert_eq!(top(cx, h, "rail-archived"), top(cx, h, "rail-trash"));
    // Drift shows on its project; the old "Projects" header and the buttons are gone.
    assert!(shown(cx, h, "rail-mobile-drift"));
    for gone in [
        "rail-projects",
        "rail-templates",
        "rail-import",
        "views-save",
    ] {
        assert!(!shown(cx, h, gone), "{gone} is not drawn in the rail");
    }
}

#[gpui::test]
fn the_hairline_menu_holds_templates_import_and_new(cx: &mut TestAppContext) {
    let (h, _, _, seen, picks) = mount(cx, vec![]);
    assert!(
        !shown(cx, h, "views"),
        "no Views header before the first view"
    );
    act(cx, h, |w, cx| w.click("rail-hairline-more", cx));
    for item in [
        "rail-menu-new-project",
        "rail-menu-new-area",
        "rail-new-view",
        "rail-import",
        "rail-wontdo",
        "rail-templates",
    ] {
        assert!(shown(cx, h, item), "{item} is in the ⋯ menu");
    }
    act(cx, h, |w, cx| w.click("rail-templates", cx));
    assert_eq!(picks.borrow().last().map(String::as_str), Some("templates"));

    act(cx, h, |w, cx| w.click("rail-hairline-more", cx));
    act(cx, h, |w, cx| w.click("rail-import", cx));
    assert_eq!(seen.borrow().last(), Some(&RailIntent::Import));

    act(cx, h, |w, cx| w.click("rail-hairline-more", cx));
    act(cx, h, |w, cx| w.click("rail-new-view", cx));
    assert_eq!(seen.borrow().last(), Some(&RailIntent::NewView));
}

#[gpui::test]
fn footer_and_new_project_row(cx: &mut TestAppContext) {
    let (h, _, _, seen, picks) = mount(cx, vec![]);
    act(cx, h, |w, cx| w.click("rail-trash", cx));
    assert_eq!(picks.borrow().last().map(String::as_str), Some("trash"));

    act(cx, h, |w, cx| w.click("rail-new-project", cx));
    act(cx, h, |w, cx| w.input("Launch", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last(),
        Some(&RailIntent::CreateProject {
            name: "Launch".into()
        })
    );
}

#[gpui::test]
fn an_area_folds_away_its_projects(cx: &mut TestAppContext) {
    let (h, ..) = mount(cx, vec![]);
    assert!(shown(cx, h, "rail-web"));
    act(cx, h, |w, cx| w.click("rail-area-a1", cx));
    assert!(!shown(cx, h, "rail-web") && !shown(cx, h, "rail-mobile"));
    assert!(shown(cx, h, "rail-side"), "other areas stay open");
    act(cx, h, |w, cx| w.click("rail-area-a1", cx));
    assert!(shown(cx, h, "rail-web"));
}

#[gpui::test]
fn a_saved_view_is_a_rail_row_with_a_menu(cx: &mut TestAppContext) {
    let (h, _, saved, ..) = mount(cx, vec![view("v1", "Website board")]);
    let views: Rc<RefCell<Vec<ViewIntent>>> = Rc::default();
    let v = views.clone();
    saved.update(cx, |s, _| {
        s.on_intent(move |i, _, _| v.borrow_mut().push(i))
    });
    for gone in ["view-v1-up", "view-v1-delete", "view-v1-rename"] {
        assert!(!shown(cx, h, gone), "{gone} waits in the row's menu");
    }
    act(cx, h, |w, cx| w.click("view-v1", cx));
    assert_eq!(
        views.borrow().last(),
        Some(&ViewIntent::Open {
            selection: "view:v1".into()
        })
    );
    act(cx, h, |w, cx| w.right_click("view-v1", cx));
    assert!(shown(cx, h, "view-v1-rename") && shown(cx, h, "view-v1-delete"));
    act(cx, h, |w, cx| w.click("view-v1-delete", cx));
    assert_eq!(
        views.borrow().last(),
        Some(&ViewIntent::Delete { id: "v1".into() })
    );
}
