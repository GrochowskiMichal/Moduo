//! NT-54 (AC12, AC14, AC22 their parts): the rail shows saved views (open, rename, reorder, delete)
//! and reaches Templates and Recently deleted; the view has its ⋯ with Export view as CSV; "Import
//! tasks…" opens from the rail; each intent reaches the app's runner, and the view ops go out with
//! the web app's rpc names and `p_*` arguments.
//!
//! The traps: `view:<id>` is the selection while the centre shows the view's place; a view gone
//! falls back once the server answered; closing the import dialog never stops the run; the CSV is
//! written with a UTF-8 byte-order mark.

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_app::tasks_frame::{CenterPane, RailPane, TasksFrame};
use moduo_app::tasks_import::{read_picked, PickedFile};
use moduo_app::tasks_places::{csv_bytes, DetailHost, PlaceIntent};
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::{TaskStatus, TemplateKind};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_commands::{ClientServer, ViewDirection, ViewOp, ViewServer};
use moduo_tasks_core::importers::run::{ImportCounts, ImportDone};
use moduo_tasks_core::trash::{TasksTrash, TrashKind, TrashedTask};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_store::templates::template_from_row;
use moduo_tasks_ui::export_menu::ExportIntent;
use moduo_tasks_ui::import_dialog::ImportIntent;
use moduo_tasks_ui::saved_views::ViewIntent;
use moduo_tasks_ui::templates_view::TemplateIntent;
use moduo_tasks_ui::trash_view::TrashIntent;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use moduo_ui::Root;
use serde_json::{json, Value};

// ── Fixtures ─────────────────────────────────────────────────────────────────

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt54-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bucket(id: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u1".into(),
        name: if system {
            "Inbox".into()
        } else {
            "Website".into()
        },
        is_system: system,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn task(id: &str, position: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: position.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        ..Task::default()
    }
}

fn view_row(id: &str, name: &str, position: f64) -> Value {
    json!({"id": id, "workspace_id": "w1", "owner_id": "u1", "name": name, "scope": "all",
        "project_id": null, "filters": [], "display": {}, "shared": false, "position": position,
        "seed": null, "created_at": "2026-10-01T00:00:00Z", "updated_at": "2026-10-01T00:00:00Z",
        "deleted_at": null})
}

fn snap(views: Vec<Value>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![task("t0", "a"), task("t1", "b")]),
        buckets: Arc::new(vec![bucket("inbox-1", true), bucket("p1", false)]),
        views: Arc::new(views),
        ..Snapshot::default()
    })
}

// ── The app's rail, centre and right pane in a window ────────────────────────

struct Host {
    frame: Entity<TasksFrame>,
    rail: Entity<RailPane>,
    center: Entity<CenterPane>,
    detail: Entity<DetailHost>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .w(px(1600.))
            .h(px(900.))
            .flex()
            .child(div().w(px(300.)).h_full().child(self.rail.clone()))
            .child(div().w(px(900.)).h_full().child(self.center.clone()))
            .child(div().w(px(400.)).h_full().child(self.detail.clone()))
    }
}

type Seen = Rc<RefCell<Vec<PlaceIntent>>>;

fn mount(
    cx: &mut TestAppContext,
    name: &str,
    views: Vec<Value>,
) -> (AnyWindowHandle, Entity<TasksFrame>, Seen) {
    cx.update(moduo_ui::init);
    let dir = folder(name);
    let slot: Rc<RefCell<Option<Entity<Host>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        let (f1, f2, f3) = (frame.clone(), frame.clone(), frame.clone());
        let host = cx.new(|cx| Host {
            frame,
            rail: cx.new(|cx| RailPane::new(f1, cx)),
            center: cx.new(|cx| CenterPane::new(f2, cx)),
            detail: cx.new(|cx| DetailHost::new(f3, cx)),
        });
        *s.borrow_mut() = Some(host.clone());
        Root::new(host, window, cx)
    });
    let host = slot.borrow().clone().unwrap();
    let frame = cx.update(|cx| host.read(cx).frame.clone());
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, _| w.activate_window()).unwrap();
    let seen: Seen = Rc::default();
    let k = seen.clone();
    frame.update(cx, |f, cx| {
        f.places().update(cx, |p, _| {
            p.on_intent(move |i| k.borrow_mut().push(i.clone()))
        });
        f.set_snapshot(snap(views), cx);
        f.pick("all", cx);
    });
    cx.run_until_parked();
    (h, frame, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn click(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) {
    let id = gpui::SharedString::from(id.to_string());
    act(cx, h, move |w, cx| w.click(id, cx));
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn last(seen: &Seen) -> PlaceIntent {
    seen.borrow()
        .last()
        .cloned()
        .expect("an intent reached the app")
}

fn pick(cx: &mut TestAppContext, h: AnyWindowHandle, frame: &Entity<TasksFrame>, place: &str) {
    frame.update(cx, |f, cx| f.pick(place, cx));
    act(cx, h, |_, _| {});
}

// ── Saved views ──────────────────────────────────────────────────────────────

#[gpui::test]
fn save_the_current_place_as_a_view_and_reopen_it(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "save-view", vec![]);
    // NV-8: New view is in the hairline's ⋯.
    click(cx, h, "rail-hairline-more");
    click(cx, h, "rail-new-view");
    act(cx, h, |w, cx| w.input("Late work", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    let PlaceIntent::View(ViewIntent::Create { name, place, .. }) = last(&seen) else {
        panic!("Save as view creates a view, got {:?}", last(&seen))
    };
    assert_eq!((name.as_str(), place.as_str()), ("Late work", "all"));

    // The server's row arrives: the view is in the rail and opens as a selection.
    frame.update(cx, |f, cx| {
        f.set_snapshot(snap(vec![view_row("v9", "Late work", 1.0)]), cx)
    });
    act(cx, h, |_, _| {});
    assert!(shown(cx, h, "view-v9"), "the view is listed under the rail");
    click(cx, h, "view-v9");
    assert_eq!(
        last(&seen),
        PlaceIntent::View(ViewIntent::Open {
            selection: "view:v9".into()
        })
    );
    let (selection, place) = cx.update(|cx| {
        let f = frame.read(cx);
        (f.selection(), f.place())
    });
    assert_eq!(selection, "view:v9", "the rail highlights the view");
    assert_eq!(place, "all", "the centre shows the view's place");
    assert_eq!(label(cx, h, "tasks-center").as_deref(), Some("Place: all"));

    // Deleted elsewhere: once the server answered, Tasks falls back off the view.
    frame.update(cx, |f, cx| f.set_snapshot(snap(vec![]), cx));
    act(cx, h, |_, _| {});
    let selection = cx.update(|cx| frame.read(cx).selection());
    assert_ne!(selection, "view:v9");
}

#[gpui::test]
fn reorder_views_persists(cx: &mut TestAppContext) {
    let views = vec![view_row("v1", "First", 1.0), view_row("v2", "Second", 2.0)];
    let (h, _, seen) = mount(cx, "reorder", views);
    // NV-8: a view's actions wait in its row menu.
    act(cx, h, |w, cx| w.right_click("view-v2", cx));
    click(cx, h, "view-v2-up");
    assert_eq!(
        last(&seen),
        PlaceIntent::View(ViewIntent::Move {
            id: "v2".into(),
            up: true
        })
    );
    act(cx, h, |w, cx| w.right_click("view-v1", cx));
    click(cx, h, "view-v1-down");
    assert_eq!(
        last(&seen),
        PlaceIntent::View(ViewIntent::Move {
            id: "v1".into(),
            up: false
        })
    );
    act(cx, h, |w, cx| w.right_click("view-v1", cx));
    click(cx, h, "view-v1-delete");
    assert_eq!(
        last(&seen),
        PlaceIntent::View(ViewIntent::Delete { id: "v1".into() })
    );
}

// ── Templates ────────────────────────────────────────────────────────────────

#[gpui::test]
fn apply_a_template_creates_its_tasks(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "apply", vec![]);
    click(cx, h, "rail-hairline-more");
    click(cx, h, "rail-templates");
    assert_eq!(
        label(cx, h, "tasks-center").as_deref(),
        Some("Place: templates")
    );
    let template = template_from_row(
        &json!({"id": "tt1", "workspace_id": "w1", "owner_id": "u1", "name": "Brief",
            "shared": false, "shareable": true,
            "summary": {"tasks": 3, "top": 1, "dated": false, "title": "Write the brief"}}),
        Some(TemplateKind::Task),
    )
    .unwrap();
    let places = cx.update(|cx| frame.read(cx).places().clone());
    places.update(cx, |p, cx| p.set_templates(vec![template], cx));
    act(cx, h, |_, _| {});
    click(cx, h, "template-tt1-use");
    assert!(
        shown(cx, h, "template-apply-create"),
        "Use… opens its dialog"
    );
    click(cx, h, "template-apply-create");
    let PlaceIntent::Template(TemplateIntent::ApplyTask {
        template_id, title, ..
    }) = last(&seen)
    else {
        panic!("Create applies the template, got {:?}", last(&seen))
    };
    assert_eq!(
        (template_id.as_str(), title.as_str()),
        ("tt1", "Write the brief")
    );
    assert!(!shown(cx, h, "template-apply-create"), "the dialog closes");
}

#[gpui::test]
fn save_as_template_from_the_detail_header(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "save-template", vec![]);
    pick(cx, h, &frame, "p1");
    frame.update(cx, |f, cx| f.select(Some("t1".into()), cx));
    act(cx, h, |_, _| {});
    // NV-11: it lives in the title row's ⋯, as in React.
    click(cx, h, "detail-more");
    click(cx, h, "detail-save-template");
    assert!(shown(cx, h, "template-save"), "the dialog opens");
    click(cx, h, "template-save");
    assert_eq!(
        last(&seen),
        PlaceIntent::Template(TemplateIntent::SaveAs {
            kind: TemplateKind::Task,
            source_id: "t1".into(),
            name: "Task t1".into(),
        })
    );
}

// ── Recently deleted ─────────────────────────────────────────────────────────

#[gpui::test]
fn restore_from_trash_with_undo_delete_for_good(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "trash", vec![]);
    click(cx, h, "rail-trash");
    assert_eq!(
        label(cx, h, "tasks-center").as_deref(),
        Some("Place: trash")
    );
    let deleted = jiff::Timestamp::now().to_string();
    let trash = TasksTrash {
        buckets: vec![],
        tasks: vec![TrashedTask {
            id: "solo".into(),
            title: "Call Ola".into(),
            bucket_id: "inbox-1".into(),
            deleted_at: Some(deleted),
            batch_id: None,
        }],
    };
    let places = cx.update(|cx| frame.read(cx).places().clone());
    places.update(cx, |p, cx| p.set_trash(Some(trash), cx));
    act(cx, h, |_, _| {});
    click(cx, h, "trash-restore-solo");
    assert_eq!(
        last(&seen),
        PlaceIntent::Trash(TrashIntent::Restore {
            kind: TrashKind::Task,
            id: "solo".into(),
            label: "Call Ola".into(),
        })
    );
    click(cx, h, "trash-delete-solo");
    assert!(shown(cx, h, "trash-confirm"), "Delete forever asks first");
    assert_eq!(seen.borrow().len(), 1, "nothing deleted before the answer");
    click(cx, h, "trash-confirm-action");
    assert_eq!(
        last(&seen),
        PlaceIntent::Trash(TrashIntent::DeleteForever {
            kind: TrashKind::Task,
            id: "solo".into(),
        })
    );
}

// ── Import ───────────────────────────────────────────────────────────────────

const ASANA: &str = "Task ID,Name,Section/Column,Completed At,Assignee,Assignee Email,Projects\n\
1,Launch email,Planning,,,,Q4\n\
2,Venue,Planning,,,,Q4\n";

#[gpui::test]
fn import_a_csv_shows_progress_and_undo_removes_the_whole_import(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "import", vec![]);
    click(cx, h, "rail-hairline-more");
    click(cx, h, "rail-import");
    assert!(
        shown(cx, h, "task-import-dialog"),
        "Import tasks… opens the dialog"
    );
    click(cx, h, "import-pick");
    assert_eq!(last(&seen), PlaceIntent::Import(ImportIntent::PickFile));
    let dialog = cx
        .update(|cx| frame.read(cx).places().read(cx).import_dialog())
        .expect("the frame holds the dialog");
    cx.update(|cx| dialog.update(cx, |d, cx| d.file_picked("q4.csv", ASANA, cx)));
    act(cx, h, |_, _| {});
    click(cx, h, "import-run");
    let PlaceIntent::Import(ImportIntent::Run { plan, .. }) = last(&seen) else {
        panic!("Import runs the plan, got {:?}", last(&seen))
    };
    assert_eq!(plan.projects[0].tasks.len(), 2);

    // Progress shows; closing the dialog leaves the run (and its dialog) with the frame.
    cx.update(|cx| dialog.update(cx, |d, cx| d.set_progress(1, 2, cx)));
    assert_eq!(
        label(cx, h, "import-progress").as_deref(),
        Some("Imported 1 of 2 tasks…")
    );
    click(cx, h, "task-import-close");
    assert!(!shown(cx, h, "task-import-dialog"), "the dialog closed");
    click(cx, h, "rail-hairline-more");
    click(cx, h, "rail-import");
    assert_eq!(
        label(cx, h, "import-progress").as_deref(),
        Some("Imported 1 of 2 tasks…"),
        "reopened, the same run"
    );

    let done = ImportDone {
        import_id: "run-1".into(),
        made: ImportCounts {
            tasks_created: 2,
            ..ImportCounts::default()
        },
        ..ImportDone::default()
    };
    cx.update(|cx| dialog.update(cx, |d, cx| d.finished(Ok(done), vec!["Q4".into()], cx)));
    act(cx, h, |_, _| {});
    click(cx, h, "import-undo");
    assert_eq!(
        last(&seen),
        PlaceIntent::Import(ImportIntent::Undo {
            import_id: "run-1".into()
        })
    );
}

#[test]
fn a_picked_file_is_read_and_named() {
    let dir = folder("picked");
    let path = dir.join("q4.csv");
    std::fs::write(&path, ASANA).unwrap();
    assert_eq!(
        read_picked(&path),
        PickedFile::Text {
            name: "q4.csv".into(),
            text: ASANA.into()
        }
    );
    assert!(matches!(
        read_picked(&dir.join("gone.csv")),
        PickedFile::Unreadable(_)
    ));
}

// ── Export ───────────────────────────────────────────────────────────────────

#[gpui::test]
fn export_writes_the_shown_rows(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "export", vec![]);
    pick(cx, h, &frame, "p1");
    click(cx, h, "view-export-btn");
    click(cx, h, "view-export-csv");
    let PlaceIntent::Export(ExportIntent::Csv { file_name, csv }) = last(&seen) else {
        panic!("Export view as CSV, got {:?}", last(&seen))
    };
    assert_eq!(file_name, "website.csv");
    assert!(csv.contains("Task t0") && csv.contains("Task t1"), "{csv}");
    let at = |s: &str| csv.find(s).unwrap();
    assert!(at("Task t0") < at("Task t1"), "in the page's order");

    // Written with a UTF-8 byte-order mark, as the web app's Blob.
    let bytes = csv_bytes(&csv);
    assert_eq!(&bytes[..3], &[0xEF, 0xBB, 0xBF]);
    let path = folder("export").join(&file_name);
    std::fs::write(&path, &bytes).unwrap();
    let back = std::fs::read(&path).unwrap();
    assert_eq!(&back[3..], csv.as_bytes());
}

// ── The view ops, with the web app's rpc names and p_* arguments ────────────

async fn server(fake: &Fake) -> ClientServer {
    let keychain = Arc::new(MemoryStore::default());
    keychain
        .save(&AuthSession {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "k",
        keychain,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    ClientServer {
        client: Client::new(&fake.url, "k", auth),
        user_id: "u1".into(),
        tz: TimeZone::UTC,
    }
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("the op was called").body).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_view_ops_go_out_as_the_web_apps() {
    let fake = Fake::start().await;
    let row = view_row("v1", "First", 1.0).to_string();
    fake.answer("/rest/v1/rpc/task_views_op_create", 200, &row);
    fake.answer("/rest/v1/rpc/task_views_op_update", 200, &row);
    fake.answer("/rest/v1/rpc/task_views_op_move", 200, &format!("[{row}]"));
    let s = server(&fake).await;
    let fields = json!({"id": "v1", "name": "First", "scope": "all", "filters": [], "display": {}});
    s.view_op(
        "w1",
        ViewOp::Create {
            fields: fields.clone(),
        },
    )
    .await
    .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/task_views_op_create"),
        json!({"p_workspace_id": "w1", "p_fields": fields})
    );
    s.view_op(
        "w1",
        ViewOp::Update {
            view_id: "v1".into(),
            patch: json!({"deleted": true}),
        },
    )
    .await
    .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/task_views_op_update"),
        json!({"p_workspace_id": "w1", "p_view_id": "v1", "p_patch": {"deleted": true}})
    );
    let moved = s
        .view_op(
            "w1",
            ViewOp::Move {
                view_id: "v1".into(),
                direction: ViewDirection::Up,
            },
        )
        .await
        .unwrap();
    assert_eq!(moved.as_array().map(Vec::len), Some(1), "your views answer");
    assert_eq!(
        body(&fake, "/rest/v1/rpc/task_views_op_move"),
        json!({"p_workspace_id": "w1", "p_view_id": "v1", "p_direction": "up"})
    );
}

#[gpui::test]
fn leaving_a_view_gives_the_place_back_its_display_and_filter(cx: &mut TestAppContext) {
    let mut row = view_row("v5", "This week", 1.0);
    row["filters"] = json!([{ "dimension": "due", "operator": "is", "values": ["week"] }]);
    row["display"] = json!({ "layout": "board" });
    let (h, frame, _) = mount(cx, "leave-view", vec![row]);
    let state = |cx: &mut TestAppContext| {
        cx.update(|cx| {
            let l = frame.read(cx).list().read(cx);
            (l.filters_json().len(), l.display().layout)
        })
    };
    let before = state(cx);
    assert_eq!(before.0, 0, "All has no Filter");
    click(cx, h, "view-v5");
    let inside = state(cx);
    assert_eq!(inside.0, 1, "the view's Filter is on the page");
    assert_ne!(inside.1, before.1, "the view's Display is on the page");

    // Another place: no view Filter there.
    pick(cx, h, &frame, "inbox");
    assert_eq!(state(cx).0, 0, "the Inbox keeps its own (empty) Filter");
    // Back on All: its own Display and Filter, not the view's.
    pick(cx, h, &frame, "all");
    assert_eq!(state(cx), before);
}
