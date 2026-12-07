//! NV-20 round 2 contract tests (specs/native-visual-parity.md): All's project headers follow the
//! sidebar's area order and name the area beside the count (`allGroupSub`), and a narrow row keeps
//! its title's floor (React's `TITLE_FLOOR_CHARS`, ten characters) while the quiet counts give way
//! whole, from their start (`COUNTS_FROM_END`, MOD-138).

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Area, Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str, name: &str) -> Bucket {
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

fn task(i: usize) -> Task {
    Task {
        id: format!("t{i}"),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task number {i}"),
        position: format!("{i:010}"),
        ..Task::default()
    }
}

fn snapshot(tasks: Vec<Task>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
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

struct Host {
    list: Entity<TaskList>,
    width: f32,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(self.width)).h(px(700.)).child(self.list.clone())
    }
}

fn mount(
    cx: &mut TestAppContext,
    snap: Arc<Snapshot>,
    width: f32,
) -> (AnyWindowHandle, Entity<TaskList>) {
    cx.update(moduo_ui::init);
    let list = cx.new(|_| TaskList::new(snap, clock()));
    let l = list.clone();
    let window = cx.add_window(move |_, _| Host { list: l, width });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), list)
}

fn frame(cx: &mut TestAppContext, h: AnyWindowHandle) {
    cx.update_window(h, |_, w, cx| w.render_frame(cx)).unwrap();
}

fn area(id: &str, name: &str, position: f64) -> Area {
    Area {
        id: id.into(),
        workspace_id: "w".into(),
        name: name.into(),
        color: None,
        position,
        shared: false,
        created_by: None,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

#[gpui::test]
fn all_groups_follow_the_areas_and_name_them(cx: &mut TestAppContext) {
    let mut website = bucket("b1", "Website");
    website.area_id = Some(Some("product".into()));
    let mut finance = bucket("b2", "Finance");
    finance.area_id = Some(Some("ops".into()));
    finance.position = "0".into();
    let on = |b: &str, i: usize| Task {
        bucket_id: b.into(),
        ..task(i)
    };
    let mut snap = (*snapshot(vec![on("b2", 1), on("b1", 2)])).clone();
    snap.buckets = Arc::new(vec![finance, website]);
    snap.areas = Arc::new(vec![
        area("product", "Product", 1.0),
        area("ops", "Operations", 2.0),
    ]);
    let (h, list) = mount(cx, Arc::new(snap), 1000.);
    list.update(cx, |l, cx| l.set_place("all", cx));
    frame(cx, h);
    assert_eq!(
        list.read_with(cx, |l, _| l.group_keys()),
        ["b1", "b2"],
        "Product's projects before Operations', whatever the projects' own order"
    );
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert_eq!(w.find("group-b1-sub").label(), Some("· Product"));
        assert_eq!(
            w.find("group-b1-count").label(),
            Some("1"),
            "the count stays"
        );
        assert_eq!(w.find("group-b2-sub").label(), Some("· Operations"));
    })
    .unwrap();
}

#[gpui::test]
fn a_narrow_row_keeps_its_title_and_drops_counts_from_the_start(cx: &mut TestAppContext) {
    let parent = Task {
        title: "Redesign the pricing page for the spring launch".into(),
        recurrence: Some(serde_json::json!({ "freq": "weekly" })),
        ..task(1)
    };
    let kids: Vec<Task> = (2..5)
        .map(|i| Task {
            parent_id: Some("t1".into()),
            ..task(i)
        })
        .collect();
    let mut all = vec![parent];
    all.extend(kids);
    let (h, _list) = mount(cx, snapshot(all), 240.);
    frame(cx, h);
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        let row = w.find("task-t1").bounds();
        let title = w.find("task-t1-title").bounds();
        assert!(
            title.size.width >= px(60.),
            "the title keeps about ten characters, got {:?}",
            title.size.width
        );
        // Repeats comes last, so it stays longest; the subtask count before it gives way first.
        let repeats = w.find("task-t1-repeats");
        assert!(repeats.visible(), "the last count stays");
        assert!(repeats.bounds().right() <= row.right());
        let subtasks = w.find("task-t1-subtasks");
        assert!(
            !subtasks.visible() || subtasks.bounds().top() >= row.bottom(),
            "the first count gives way whole: {:?}",
            subtasks.bounds()
        );
    })
    .unwrap();
}
