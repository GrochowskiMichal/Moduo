//! The rail drawn headless (old GPUI `rail.rs`, `projects.rs` and `views.rs` drawing tests): rows
//! in React's order with their ids, labels and counts, the drift mark, the hairline's ⋯, areas
//! folding, the Views group and a view row's menu, "+ New project" and its field, rename in
//! place, the project row's menu, reorder by drag, Archived and the footer.

use moduo_tasks_core::table::Table;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Area, Bucket, Task, TaskQueueEntry};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{RailIntent, TasksIntent, ViewIntent};
use moduo_tasks_ui::rail::rail_view;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksHost, TasksUi};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime};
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

fn mount_ui(views: Vec<Value>) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(snapshot(views));
    t.act(|t| t.pick("all"));
    t.take_intents();
    t
}

struct Host {
    t: TasksUi,
    ran: Vec<TasksIntent>,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = rail_view::<Host>(&s.t, &mut ov);
    root(body, ov)
}

const RAIL: (f32, f32) = (260.0, 900.0);

fn mount(t: TasksUi) -> Runtime<Host> {
    let mut rt = Runtime::new(Host { t, ran: Vec::new() }, view, RAIL, Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn rail(views: Vec<Value>) -> Runtime<Host> {
    mount(mount_ui(views))
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
}

fn live(rt: &Runtime<Host>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn label(rt: &Runtime<Host>, key: &str) -> Option<String> {
    live(rt, key).and_then(|e| e.label)
}

fn rect(rt: &Runtime<Host>, key: &str) -> [f32; 4] {
    live(rt, key).unwrap_or_else(|| panic!("no {key}")).rect
}

fn center(rt: &Runtime<Host>, key: &str) -> (f32, f32) {
    let r = rect(rt, key);
    (r[0] + r[2] / 2.0, r[1] + r[3] / 2.0)
}

fn ran(rt: &mut Runtime<Host>) -> Vec<TasksIntent> {
    let mut out = Vec::new();
    rt.update(|s, _| out = std::mem::take(&mut s.ran));
    out
}

fn click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

fn drag_to(rt: &mut Runtime<Host>, from: (f32, f32), to: (f32, f32)) {
    rt.pointer_move(from.0, from.1);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(from.0, from.1);
    rt.frame(1.0 / 60.0);
    for i in 1..=10 {
        let k = i as f32 / 10.0;
        rt.pointer_move(from.0 + (to.0 - from.0) * k, from.1 + (to.1 - from.1) * k);
        rt.frame(1.0 / 60.0);
    }
    settle(rt);
}

fn release(rt: &mut Runtime<Host>, at: (f32, f32)) {
    rt.pointer_up(at.0, at.1);
    settle(rt);
}

fn top(rt: &Runtime<Host>, key: &str) -> f32 {
    rect(rt, key)[1]
}

fn shown(rt: &Runtime<Host>, key: &str) -> bool {
    live(rt, key).is_some()
}

fn press(rt: &mut Runtime<Host>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn typed(rt: &mut Runtime<Host>, text: &str) {
    rt.key(KeyEvent::from(Key::Text(text.into())));
    settle(rt);
}

fn right_click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = center(rt, key);
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.secondary_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.secondary_up(x, y);
    settle(rt);
}

fn rails(rt: &mut Runtime<Host>) -> Vec<RailIntent> {
    ran(rt)
        .into_iter()
        .filter_map(|i| match i {
            TasksIntent::Rail(r) => Some(r),
            _ => None,
        })
        .collect()
}

fn picks(rt: &mut Runtime<Host>) -> String {
    let mut sel = String::new();
    rt.update(|s, _| sel = (*s.t.ctx.selection).clone());
    sel
}

#[test]
fn the_rail_draws_in_reacts_order_with_labels_and_counts() {
    let rt = rail(vec![view_row("v1", "Website board")]);
    let order = [
        "rail-inbox",
        "rail-today",
        "rail-upcoming",
        "rail-mine",
        "rail-hairline",
        "rail-all",
        "views-header",
        "view-v1",
        "rail-loose",
        "rail-area-a1-header",
        "rail-web",
        "rail-mobile",
        "rail-area-a2-header",
        "rail-side",
        "rail-new-project",
    ];
    let tops: Vec<f32> = order.iter().map(|k| top(&rt, k)).collect();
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
    // The footer is pinned under the rows, its two items side by side.
    assert!(top(&rt, "rail-archived") > top(&rt, "rail-new-project"));
    assert_eq!(top(&rt, "rail-archived"), top(&rt, "rail-trash"));
    // Labels and counts.
    assert_eq!(label(&rt, "rail-inbox").as_deref(), Some("Inbox"));
    assert_eq!(label(&rt, "rail-today").as_deref(), Some("Focus"));
    assert_eq!(label(&rt, "rail-web").as_deref(), Some("Website"));
    assert_eq!(label(&rt, "view-v1").as_deref(), Some("Website board"));
    assert_eq!(
        label(&rt, "rail-new-project").as_deref(),
        Some("New project")
    );
    let text = |k: &str| live(&rt, k).and_then(|e| e.text);
    assert_eq!(text("rail-inbox-count").as_deref(), Some("1"));
    assert_eq!(text("rail-today-count").as_deref(), Some("1"));
    assert_eq!(text("rail-all-count").as_deref(), Some("4"));
    assert_eq!(text("rail-web-count").as_deref(), Some("2"));
    assert_eq!(text("rail-area-a1-count").as_deref(), Some("3"));
    assert!(!shown(&rt, "rail-side-count"), "no count at 0");
    assert!(!shown(&rt, "rail-upcoming-count"));
    // Drift shows on its project only; the old buttons are gone.
    assert!(shown(&rt, "rail-mobile-drift"));
    assert!(!shown(&rt, "rail-web-drift"));
    for gone in [
        "rail-projects",
        "rail-templates",
        "rail-import",
        "views-save",
    ] {
        assert!(!shown(&rt, gone), "{gone} is not drawn in the rail");
    }
    // The current place takes the row's selected state.
    assert!(live(&rt, "rail-all").unwrap().item_selected);
}

#[test]
fn a_row_picks_its_place() {
    let mut rt = rail(vec![]);
    click(&mut rt, "rail-web");
    assert_eq!(picks(&mut rt), "web");
    assert!(live(&rt, "rail-web").unwrap().item_selected);
    click(&mut rt, "rail-trash");
    assert_eq!(picks(&mut rt), "trash");
}

#[test]
fn the_hairline_menu_holds_templates_import_and_new() {
    let mut rt = rail(vec![]);
    assert!(
        !shown(&rt, "views-header"),
        "no Views header before the first view"
    );
    assert!(!shown(&rt, "rail-templates"), "Templates waits in the ⋯");
    click(&mut rt, "rail-hairline-more");
    for item in [
        "rail-menu-new-project",
        "rail-menu-new-from-template",
        "rail-menu-new-area",
        "rail-new-view",
        "rail-import",
        "rail-wontdo",
        "rail-templates",
        "rail-show-me-around",
    ] {
        assert!(shown(&rt, item), "{item} is in the ⋯ menu");
    }
    assert_eq!(
        live(&rt, "rail-show-me-around")
            .and_then(|e| e.label)
            .as_deref(),
        Some("Show me around")
    );
    click(&mut rt, "rail-templates");
    assert_eq!(picks(&mut rt), "templates");

    click(&mut rt, "rail-hairline-more");
    click(&mut rt, "rail-new-view");
    assert!(rails(&mut rt).contains(&RailIntent::NewView));
    assert!(shown(&rt, "views-name"), "the new view's name field opens");
    typed(&mut rt, "Mine this week");
    press(&mut rt, Key::Enter);
    let made = ran(&mut rt);
    assert!(
        made.iter().any(|i| matches!(i,
            TasksIntent::View(ViewIntent::Create { name, place, .. })
                if name == "Mine this week" && place == "templates")),
        "Enter saves the view: {made:?}"
    );
}

#[test]
fn an_area_folds_away_its_projects() {
    let mut rt = rail(vec![]);
    assert!(shown(&rt, "rail-web"));
    click(&mut rt, "rail-area-a1");
    assert!(!shown(&rt, "rail-web") && !shown(&rt, "rail-mobile"));
    assert!(shown(&rt, "rail-side"), "other areas stay open");
    assert_eq!(live(&rt, "rail-area-a1").unwrap().expanded, Some(false));
    click(&mut rt, "rail-area-a1");
    assert!(shown(&rt, "rail-web"));
}

#[test]
fn a_saved_view_is_a_rail_row_with_a_menu() {
    let mut rt = rail(vec![
        view_row("v1", "Website board"),
        view_row("v2", "Mine"),
    ]);
    for gone in ["view-v1-up", "view-v1-delete", "view-v1-rename"] {
        assert!(!shown(&rt, gone), "{gone} waits in the row's menu");
    }
    click(&mut rt, "view-v1");
    assert_eq!(picks(&mut rt), "view:v1");
    ran(&mut rt);
    right_click(&mut rt, "view-v1");
    assert!(shown(&rt, "view-v1-rename") && shown(&rt, "view-v1-delete"));
    assert!(
        !shown(&rt, "view-v2-rename"),
        "only the pressed row's menu opens"
    );
    click(&mut rt, "view-v1-delete");
    assert!(ran(&mut rt).contains(&TasksIntent::View(ViewIntent::Delete { id: "v1".into() })));
    // The Views group folds.
    click(&mut rt, "views");
    assert!(!shown(&rt, "view-v1"));
}

#[test]
fn new_project_rename_colour_archive_delete_and_restore() {
    let mut rt = rail(vec![]);
    // Create: New project, a name, Enter.
    click(&mut rt, "rail-new-project");
    assert!(
        shown(&rt, "rail-new-project-row"),
        "the row turns into a field"
    );
    assert_eq!(
        label(&rt, "rail-new-project-field").as_deref(),
        Some("Project name — Enter to add")
    );
    typed(&mut rt, "Launch");
    press(&mut rt, Key::Enter);
    assert_eq!(
        rails(&mut rt),
        vec![RailIntent::CreateProject {
            name: "Launch".into()
        }]
    );
    assert!(shown(&rt, "rail-new-project"), "the quiet row is back");

    // Esc throws a draft away.
    click(&mut rt, "rail-new-project");
    typed(&mut rt, "Nope");
    press(&mut rt, Key::Escape);
    assert!(rails(&mut rt).is_empty());
    assert!(shown(&rt, "rail-new-project"));

    // Rename in place, from the row's right-press menu.
    right_click(&mut rt, "rail-web");
    assert!(shown(&rt, "rail-web-rename"));
    click(&mut rt, "rail-web-rename");
    assert!(shown(&rt, "rail-rename-web"), "the row turns into a field");
    for _ in 0.."Website".len() {
        press(&mut rt, Key::Backspace);
    }
    typed(&mut rt, "Site");
    press(&mut rt, Key::Enter);
    assert_eq!(
        rails(&mut rt),
        vec![RailIntent::RenameProject {
            id: "web".into(),
            name: "Site".into()
        }]
    );

    // Colour, from the ⋯.
    click(&mut rt, "rail-web-more");
    click(&mut rt, "rail-web-color-teal");
    assert_eq!(
        rails(&mut rt),
        vec![RailIntent::ColorProject {
            id: "web".into(),
            color: Some("teal".into())
        }]
    );

    // Archive… and Delete project… open their dialogs.
    right_click(&mut rt, "rail-web");
    click(&mut rt, "rail-web-archive");
    assert!(rt.state.t.dialogs.archive.is_open() || !rails(&mut rt).is_empty());
    rt.update(|s, _| s.t.dialogs = Default::default());
    right_click(&mut rt, "rail-mobile");
    click(&mut rt, "rail-mobile-delete");
    assert!(rt.state.t.dialogs.delete.is_open());

    // The Inbox's menu: New project and New from template only.
    rt.update(|s, _| s.t.dialogs = Default::default());
    right_click(&mut rt, "rail-inbox");
    assert!(shown(&rt, "rail-inbox-new-project"));
    for item in [
        "rail-inbox-rename",
        "rail-inbox-archive",
        "rail-inbox-delete",
    ] {
        assert!(!shown(&rt, item), "{item}");
    }
    press(&mut rt, Key::Escape);

    // A project row's + starts a task there.
    click(&mut rt, "rail-loose-add");
    assert_eq!(
        rails(&mut rt),
        vec![RailIntent::NewTaskIn { id: "loose".into() }]
    );
}

#[test]
fn archived_lists_and_restores() {
    let mut t = mount_ui(vec![]);
    let mut snap = (**t.ctx.snapshot).clone();
    let mut old = bucket("old", "Old project", None);
    old.archived_at = Some("2026-09-01T00:00:00Z".into());
    snap.archived_buckets = Arc::new(vec![old]);
    t.set_snapshot(Arc::new(snap));
    let mut rt = mount(t);
    assert!(!shown(&rt, "archived-old"));
    click(&mut rt, "rail-archived");
    assert!(shown(&rt, "archived-old"), "the archived project is listed");
    assert_eq!(label(&rt, "archived-old").as_deref(), Some("Old project"));
    click(&mut rt, "archived-old-restore");
    assert_eq!(
        rails(&mut rt),
        vec![RailIntent::UnarchiveProject { id: "old".into() }]
    );
    click(&mut rt, "rail-archived");
    assert!(!shown(&rt, "archived-old"));
}

#[test]
fn a_project_drags_to_a_new_place() {
    let mut rt = rail(vec![]);
    let (from, to) = (center(&rt, "rail-mobile"), center(&rt, "rail-web"));
    drag_to(&mut rt, from, to);
    assert_eq!(rt.state.t.rail.dragging.as_deref(), Some("mobile"));
    release(&mut rt, to);
    match rails(&mut rt).last() {
        Some(RailIntent::ReorderProject { id, order, .. }) => {
            assert_eq!(id, "mobile");
            let m = order.iter().position(|o| o == "mobile").unwrap();
            let w = order.iter().position(|o| o == "web").unwrap();
            assert!(
                m < w,
                "it lands before the row it was dropped on: {order:?}"
            );
        }
        other => panic!("expected a reorder, got {other:?}"),
    }
    assert!(rt.state.t.rail.dragging.is_none());
}

#[test]
fn the_rail_knows_the_row_under_a_point() {
    let rt = rail(vec![]);
    let (x, y) = center(&rt, "rail-today");
    assert_eq!(rt.state.t.rail.row_at(x, y), Some("today"));
    let (x, y) = center(&rt, "rail-inbox");
    assert_eq!(
        rt.state.t.rail.drop_at(x, y),
        Some(None),
        "the Inbox swallows a drop"
    );
    let (x, y) = center(&rt, "rail-web");
    assert_eq!(rt.state.t.rail.row_at(x, y), Some("web"));
}

#[test]
fn without_edit_rights_the_rail_offers_no_edits() {
    let mut t = mount_ui(vec![]);
    t.set_can_edit(false);
    let mut rt = mount(t);
    assert!(!shown(&rt, "rail-new-project"));
    assert!(!shown(&rt, "rail-web-more") && !shown(&rt, "rail-web-add"));
    click(&mut rt, "rail-hairline-more");
    assert!(!shown(&rt, "rail-menu-new-project"));
    assert!(shown(&rt, "rail-templates"));
}
