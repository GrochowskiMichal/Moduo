//! NT-56 review: a read that fails says so ("Couldn't load"), never an empty list that reads as
//! no time; and without a data folder this device's id still lasts for the process.
//! React: `time-report-sheet.tsx` ("Couldn't load the report").

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use moduo_app::tasks_frame::{CenterPane, RailPane, TasksFrame};
use moduo_app::tasks_places::DetailHost;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::time_view::TimeIntent;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use moduo_ui::Root;

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt56-review-{name}-{}", std::process::id()));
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

fn task(id: &str, tracked: i64) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        time_spent_seconds: tracked,
        ..Task::default()
    }
}

fn snap() -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![task("t0", 0), task("t1", 1800)]),
        buckets: Arc::new(vec![bucket("inbox-1", true), bucket("p1", false)]),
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
            .h(px(1200.))
            .flex()
            .child(div().w(px(300.)).h_full().child(self.rail.clone()))
            .child(div().w(px(800.)).h_full().child(self.center.clone()))
            .child(div().w(px(500.)).h_full().child(self.detail.clone()))
    }
}

type Seen = Rc<RefCell<Vec<TimeIntent>>>;

fn mount(cx: &mut TestAppContext, name: &str) -> (AnyWindowHandle, Entity<TasksFrame>, Seen) {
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
        f.time().update(cx, |t, _| {
            t.on_intent(move |i| k.borrow_mut().push(i.clone()))
        });
        f.set_snapshot(snap(), cx);
        f.pick("p1", cx);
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

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn entries_that_cant_be_read_say_so(cx: &mut TestAppContext) {
    let (h, frame, _) = mount(cx, "entries-failed");
    frame.update(cx, |f, cx| f.select(Some("t1".into()), cx));
    act(cx, h, |_, _| {});
    click(cx, h, "detail-time");
    assert!(
        label(cx, h, "time-entries-failed").is_none(),
        "not before a read"
    );
    let time = cx.update(|cx| frame.read(cx).time().clone());
    time.update(cx, |t, cx| t.entries_failed(cx));
    act(cx, h, |_, _| {});
    assert_eq!(
        label(cx, h, "time-entries-failed").as_deref(),
        Some("Couldn't load your entries")
    );
    time.update(cx, |t, cx| t.set_entries(Vec::new(), cx));
    act(cx, h, |_, _| {});
    assert!(
        label(cx, h, "time-entries-failed").is_none(),
        "a read that works clears it"
    );
}

#[gpui::test]
fn a_report_that_cant_be_read_says_so(cx: &mut TestAppContext) {
    let (h, frame, _) = mount(cx, "report-failed");
    click(cx, h, "view-export-btn");
    click(cx, h, "view-time-report");
    assert!(label(cx, h, "time-report-failed").is_none());
    let time = cx.update(|cx| frame.read(cx).time().clone());
    time.update(cx, |t, cx| t.report_failed(cx));
    act(cx, h, |_, _| {});
    assert_eq!(
        label(cx, h, "time-report-failed").as_deref(),
        Some("Couldn't load the report")
    );
}

#[test]
fn without_a_data_folder_the_device_id_lasts_for_the_process() {
    let one = moduo_app::tasks_time::device_id(None);
    assert_eq!(moduo_app::tasks_time::device_id(None), one);
    let dir = folder("device");
    let kept = moduo_app::tasks_time::device_id(Some(&dir));
    assert_eq!(
        moduo_app::tasks_time::device_id(Some(&dir)),
        kept,
        "kept in the folder"
    );
}
