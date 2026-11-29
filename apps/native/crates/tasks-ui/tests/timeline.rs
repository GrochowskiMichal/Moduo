//! NT-46 contract: the Timeline builds only the rows on screen, and opens with Today in view.
//! React: `task-timeline-view.tsx`, `use-timeline-viewport.ts`.

#![allow(dead_code, unused_imports)]

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Section, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_keys::timeline_bindings;
use moduo_tasks_ui::timeline_view::{TimelineIntent, TimelineView};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str) -> Bucket {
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
fn task(id: &str, position: &str, due: Option<&str>) -> Task {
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

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

struct Host {
    view: Entity<TimelineView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.view.clone())
    }
}

#[derive(Default)]
struct Seen {
    intents: Vec<TimelineIntent>,
}

fn mount(
    cx: &mut TestAppContext,
    tasks: Vec<Task>,
    place: &str,
) -> (AnyWindowHandle, Entity<TimelineView>, Rc<RefCell<Seen>>) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| cx.bind_keys(timeline_bindings()));
    let snap = Arc::new(Snapshot {
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("p1")]),
        sections: Arc::new(vec![Section {
            id: "s1".into(),
            workspace_id: "w".into(),
            project_id: "p1".into(),
            name: "Launch".into(),
            position: 1.0,
            starts_on: None,
            ends_on: None,
            created_at: String::new(),
            updated_at: String::new(),
        }]),
        ..Snapshot::default()
    });
    let place = place.to_string();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|cx| {
            let mut v = TimelineView::new(snap, clock());
            v.set_place(&place, cx);
            v
        });
        Host { view }
    });
    let host = window.root(cx).unwrap();
    let view = cx.update(|cx| host.read(cx).view.clone());
    let seen: Rc<RefCell<Seen>> = Rc::default();
    let s = seen.clone();
    view.update(cx, |v, _| {
        v.on_intent(move |i, _, _| s.borrow_mut().intents.push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    let v = view.clone();
    act(cx, h, move |w, cx| v.update(cx, |v, cx| v.focus(w, cx)));
    (h, view, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
}

fn find(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    id: &str,
) -> Option<gpui::test::ElementSnapshot> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
    })
    .unwrap()
}

#[gpui::test]
fn two_thousand_rows_build_only_what_is_visible(cx: &mut TestAppContext) {
    let tasks: Vec<Task> = (0..2000)
        .map(|i| {
            let day = format!("2026-{:02}-{:02}", 1 + (i % 12), 1 + (i % 28));
            task(&format!("t{i}"), &format!("a{i:05}"), Some(&day))
        })
        .collect();
    let (h, v, _) = mount(cx, tasks, "p1");
    act(cx, h, |_, _| {});
    let rows = cx.update(|cx| v.read(cx).rows().len());
    assert!(rows >= 2000, "every task has a row: {rows}");
    let built = cx.update(|cx| v.read(cx).rows_built());
    assert!(built > 0 && built < 100, "built {built} rows");
}

#[gpui::test]
fn today_is_in_view_on_open(cx: &mut TestAppContext) {
    let tasks = vec![
        task("t0", "a", Some("2025-01-10")),
        task("t1", "b", Some("2027-06-01")),
    ];
    let (h, _, _) = mount(cx, tasks, "p1");
    let track = find(cx, h, "timeline-track").expect("the track").bounds();
    let today = find(cx, h, "timeline-today")
        .expect("the today line")
        .bounds();
    assert!(
        today.left() >= track.left() && today.right() <= track.right(),
        "today {today:?} in track {track:?}"
    );
    assert!(today.top() >= track.top() && today.bottom() <= track.bottom());
}
