//! NT-34 contract (AC14 its part): projects can be created, renamed in place, coloured, reordered by
//! drag, archived, deleted and restored from the rail; the Inbox can't be renamed, archived or
//! deleted. React: `bucket-rail.tsx` :246-673 (menus :933-1000, :1233-1272), `archived-projects-view.tsx`.
//!
//! The trap: the rail reports what the person asked for (`RailIntent`); the owner runs the commands
//! and hands the rail the snapshot back, so a refused write never leaves the rail showing it.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::Bucket;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::rail_view::{RailIntent, RailView};
use moduo_ui::gpui::test::{TestEventExt as _, TestWindowExt as _};
use moduo_ui::gpui::{
    self, div, point, prelude::*, px, AnyWindowHandle, Context, Entity, MouseButton, Pixels,
    TestAppContext, Window,
};

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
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
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn snapshot() -> Arc<Snapshot> {
    let mut old = bucket("p3", "Old site", false);
    old.archived_at = Some("2026-10-03T10:00:00.000Z".into());
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        buckets: Arc::new(vec![
            bucket("inbox", "Inbox", true),
            bucket("p1", "Acme", false),
            bucket("p2", "Website", false),
        ]),
        archived_buckets: Arc::new(vec![old]),
        ..Snapshot::default()
    })
}

struct Host {
    rail: Entity<RailView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(280.)).h(px(700.)).child(self.rail.clone())
    }
}

type Seen = Rc<RefCell<Vec<RailIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Seen) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| Host {
        rail: cx.new(|_| RailView::new(snap, "p1")),
    });
    let host = window.root(cx).unwrap();
    let seen: Seen = Rc::default();
    let s = seen.clone();
    cx.update(|cx| {
        let rail = host.read(cx).rail.clone();
        rail.update(cx, |r, _| {
            r.on_intent(move |i, _, _| s.borrow_mut().push(i))
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn exists(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

fn center(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> gpui::Point<Pixels> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds().center()
    })
    .unwrap()
}

fn last(seen: &Seen) -> RailIntent {
    seen.borrow().last().cloned().expect("an intent")
}

#[gpui::test]
fn create_rename_colour_reorder_archive_delete_restore(cx: &mut TestAppContext) {
    let (h, seen) = mount(cx);

    // Create: New project, a name, Enter.
    act(cx, h, |w, cx| w.click("rail-new-project", cx));
    act(cx, h, |w, cx| w.input("Launch", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        last(&seen),
        RailIntent::CreateProject {
            name: "Launch".into()
        }
    );

    // Rename in place.
    act(cx, h, |w, cx| w.right_click("rail-p1", cx));
    act(cx, h, |w, cx| w.click("rail-p1-rename", cx));
    assert!(
        exists(cx, h, "rail-rename-p1"),
        "the row turns into a field"
    );
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("Acme rebrand", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        last(&seen),
        RailIntent::RenameProject {
            id: "p1".into(),
            name: "Acme rebrand".into()
        }
    );

    // Colour.
    act(cx, h, |w, cx| w.right_click("rail-p1", cx));
    act(cx, h, |w, cx| w.click("rail-p1-color-teal", cx));
    assert_eq!(
        last(&seen),
        RailIntent::ColorProject {
            id: "p1".into(),
            color: Some("teal".into())
        }
    );

    // Reorder by drag: Website onto Acme lands before it.
    let (from, to) = (center(cx, h, "rail-p2"), center(cx, h, "rail-p1"));
    act(cx, h, |w, cx| w.pointer_down(from, MouseButton::Left, cx));
    for step in 1..=6 {
        let f = step as f32 / 6.;
        let at = point(from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f);
        act(cx, h, |w, cx| {
            w.pointer_move(at, Some(MouseButton::Left), cx)
        });
    }
    act(cx, h, |w, cx| w.pointer_up(to, MouseButton::Left, cx));
    match last(&seen) {
        RailIntent::ReorderProject { id, order, .. } => {
            assert_eq!(id, "p2");
            assert_eq!(order, vec!["p2".to_string(), "p1".to_string()]);
        }
        other => panic!("expected a reorder, got {other:?}"),
    }

    // Archive and delete.
    act(cx, h, |w, cx| w.right_click("rail-p1", cx));
    act(cx, h, |w, cx| w.click("rail-p1-archive", cx));
    assert_eq!(last(&seen), RailIntent::ArchiveProject { id: "p1".into() });
    act(cx, h, |w, cx| w.right_click("rail-p2", cx));
    act(cx, h, |w, cx| w.click("rail-p2-delete", cx));
    assert_eq!(last(&seen), RailIntent::DeleteProject { id: "p2".into() });

    // The Inbox can't be renamed, archived or deleted.
    act(cx, h, |w, cx| w.right_click("rail-inbox", cx));
    for item in [
        "rail-inbox-rename",
        "rail-inbox-archive",
        "rail-inbox-delete",
    ] {
        assert!(!exists(cx, h, item), "{item}");
    }
    act(cx, h, |w, cx| w.press("escape", cx));

    // Restore from Archived.
    act(cx, h, |w, cx| w.click("rail-archived", cx));
    assert!(
        exists(cx, h, "archived-p3"),
        "the archived project is listed"
    );
    act(cx, h, |w, cx| w.click("archived-p3-restore", cx));
    assert_eq!(
        last(&seen),
        RailIntent::UnarchiveProject { id: "p3".into() }
    );
}

// ── NT-35: the project panel, the statuses editor and drift triage (AC14 its part) ──
// React: `project-panel.tsx` :451-512, `statuses-dialog.tsx`, `drift-triage-dialog.tsx`.

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_ui::drift_triage::{DriftTriage, TriageIntent};
use moduo_tasks_ui::project_panel::{ProjectIntent, ProjectPanel};
use moduo_tasks_ui::statuses_dialog::{StatusIntent, StatusesDialog};
use moduo_tasks_ui::words::Clock;

fn clock35() -> Clock {
    Clock {
        now: jiff::civil::date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(jiff::tz::TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn ptask(id: &str, done: bool, section: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        status: if done {
            TaskStatus::Done
        } else {
            TaskStatus::Todo
        },
        status_category: Some(if done {
            TaskStatusCategory::Done
        } else {
            TaskStatusCategory::Todo
        }),
        section_id: Some(section.map(String::from)),
        ..Task::default()
    }
}

struct Panel35 {
    view: moduo_ui::gpui::AnyView,
}

impl Render for Panel35 {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(480.)).h(px(800.)).child(self.view.clone())
    }
}

fn mount35<V: Render + 'static>(
    cx: &mut TestAppContext,
    make: impl FnOnce(&mut Context<V>) -> V + 'static,
) -> (AnyWindowHandle, Entity<V>) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(make);
        Panel35 { view: view.into() }
    });
    let host = window.root(cx).unwrap();
    let view = cx.update(|cx| host.read(cx).view.clone().downcast::<V>().unwrap());
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), view)
}

fn label35(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn the_panel_shows_progress_and_sections(cx: &mut TestAppContext) {
    let section = moduo_contracts::task_rows::section_row_to_model(&serde_json::json!({
        "id": "s1", "workspace_id": "w", "project_id": "p1", "name": "Design", "position": "a",
        "starts_on": null, "ends_on": null, "created_at": "", "updated_at": "", "deleted_at": null
    }))
    .unwrap();
    let mut snap = (*snapshot()).clone();
    snap.tasks = Arc::new(vec![
        ptask("t1", true, Some("s1")),
        ptask("t2", false, Some("s1")),
        ptask("t3", false, None),
    ]);
    snap.sections = Arc::new(vec![section]);
    let snap = Arc::new(snap);
    let (h, panel) = mount35(cx, move |_| ProjectPanel::new(snap, clock35()));
    let seen: Rc<RefCell<Vec<ProjectIntent>>> = Rc::default();
    let s = seen.clone();
    panel.update(cx, |p, cx| {
        p.on_intent(move |i, _, _| s.borrow_mut().push(i));
        p.set_project(Some("p1".into()), cx);
    });
    cx.run_until_parked();
    assert_eq!(label35(cx, h, "project-title").as_deref(), Some("Acme"));
    assert_eq!(
        label35(cx, h, "project-progress").as_deref(),
        Some("1 of 3 done")
    );
    let row = label35(cx, h, "project-section-s1").unwrap_or_default();
    assert!(row.contains("Design") && row.contains("1 of 2"), "{row}");

    // Sections are added from the panel.
    act(cx, h, |w, cx| w.click("project-add-section", cx));
    act(cx, h, |w, cx| w.input("Build", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(ProjectIntent::AddSection {
            project_id: "p1".into(),
            name: "Build".into()
        })
    );
    act(cx, h, |w, cx| w.click("project-edit-statuses", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(ProjectIntent::EditStatuses {
            project_id: "p1".into()
        })
    );
}

fn status(id: &str, name: &str, category: TaskStatusCategory, position: f64) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

#[gpui::test]
fn statuses_editor_add_rename_reorder_within_a_category_delete_with_a_replacement(
    cx: &mut TestAppContext,
) {
    use TaskStatusCategory::*;
    let set = vec![
        status("s-backlog", "Backlog", Backlog, 1.0),
        status("s-todo", "To do", Todo, 1.0),
        status("s-next", "Next", Todo, 2.0),
        status("s-doing", "Doing", InProgress, 1.0),
        status("s-done", "Done", Done, 1.0),
        status("s-wont", "Won’t do", WontDo, 1.0),
    ];
    let (h, dialog) = mount35(cx, move |_| {
        StatusesDialog::new(Some("Acme".into()), set, true)
    });
    let seen: Rc<RefCell<Vec<StatusIntent>>> = Rc::default();
    let s = seen.clone();
    dialog.update(cx, |d, _| {
        d.on_intent(move |i, _, _| s.borrow_mut().push(i))
    });
    assert_eq!(
        label35(cx, h, "statuses-title").as_deref(),
        Some("Statuses · Acme")
    );

    act(cx, h, |w, cx| w.click("statuses-add-todo", cx));
    act(cx, h, |w, cx| w.input("Later", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(StatusIntent::Create {
            category: Todo,
            name: "Later".into()
        })
    );

    act(cx, h, |w, cx| w.click("status-s-next-name", cx));
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("Up next", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(StatusIntent::Rename {
            id: "s-next".into(),
            name: "Up next".into()
        })
    );

    // Up within its category: first there (after nothing).
    act(cx, h, |w, cx| w.click("status-s-next-up", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(StatusIntent::Move {
            id: "s-next".into(),
            after: None
        })
    );

    // Delete: its tasks go to the category's first other status (the server's replacement).
    act(cx, h, |w, cx| w.click("status-s-next-delete", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(StatusIntent::Delete {
            id: "s-next".into()
        })
    );

    // A category always keeps one status.
    let before = seen.borrow().len();
    act(cx, h, |w, cx| w.click("status-s-doing-delete", cx));
    assert_eq!(
        seen.borrow().len(),
        before,
        "the last status of a category can't be deleted"
    );
}

#[gpui::test]
fn drift_triage_lists_what_needs_a_decision(cx: &mut TestAppContext) {
    let mut a = ptask("t1", false, None);
    a.scheduled_at = Some("2026-10-07T09:00:00.000Z".into());
    let mut b = ptask("t2", false, None);
    b.scheduled_at = Some("2026-10-08T15:00:00.000Z".into());
    let (h, triage) = mount35(cx, move |_| {
        DriftTriage::new("Acme".into(), vec![a, b], true, clock35())
    });
    let seen: Rc<RefCell<Vec<TriageIntent>>> = Rc::default();
    let s = seen.clone();
    triage.update(cx, |t, _| {
        t.on_intent(move |i, _, _| s.borrow_mut().push(i))
    });
    assert_eq!(
        label35(cx, h, "triage-title").as_deref(),
        Some("Acme · 2 drifted")
    );
    assert!(label35(cx, h, "triage-t1").is_some() && label35(cx, h, "triage-t2").is_some());
    act(cx, h, |w, cx| w.click("triage-all-ignore", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TriageIntent::Ignore {
            ids: vec!["t1".into(), "t2".into()]
        })
    );
    act(cx, h, |w, cx| w.click("triage-t2-tomorrow", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TriageIntent::Reschedule {
            ids: vec!["t2".into()],
            days: 1
        })
    );
}
