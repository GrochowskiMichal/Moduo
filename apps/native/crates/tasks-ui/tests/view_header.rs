//! NV-9 contract (AC7): the view header matches `plan-view-header.tsx`: the title, then the open
//! count apart from it; Search, Filter and Display; the view switch; the one primary "+ New". Under a
//! 576 px centre (the kit's `@max-xl`, 36rem) Filter and Display drop their words and stay icons.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Bounds, Context, Entity, Pixels, TestAppContext,
    Window,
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
        div()
            .flex()
            .w(px(self.width))
            .h(px(700.))
            .child(div().w(px(self.width)).h_full().child(self.list.clone()))
    }
}

fn mount(cx: &mut TestAppContext, snap: Arc<Snapshot>, width: f32) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap.clone(), clock());
            l.set_place("b1", cx);
            l
        });
        Host { list, width }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    // Two frames: a width measured in one frame shapes the next.
    for _ in 0..2 {
        cx.update_window(h, |_, w, cx| w.render_frame(cx)).unwrap();
        cx.run_until_parked();
    }
    h
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Bounds<Pixels> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds()
    })
    .unwrap()
}

fn three_one_done() -> Arc<Snapshot> {
    let mut done = task(2);
    done.status = TaskStatus::Done;
    snapshot(vec![task(0), task(1), done])
}

#[gpui::test]
fn the_title_comes_first_and_the_open_count_after_it(cx: &mut TestAppContext) {
    let h = mount(cx, three_one_done(), 900.);
    assert_eq!(label(cx, h, "view-title").as_deref(), Some("Acme rebrand"));
    assert_eq!(
        label(cx, h, "view-count").as_deref(),
        Some("2"),
        "open tasks only"
    );
    assert!(bounds(cx, h, "view-title").right() <= bounds(cx, h, "view-count").left());
}

#[gpui::test]
fn the_controls_run_search_filter_display_switch_new(cx: &mut TestAppContext) {
    let h = mount(cx, three_one_done(), 900.);
    assert_eq!(label(cx, h, "view-search").as_deref(), Some("Search"));
    assert_eq!(
        label(cx, h, "filter-menu-trigger").as_deref(),
        Some("Filter")
    );
    assert_eq!(
        label(cx, h, "display-menu-trigger").as_deref(),
        Some("Display")
    );
    assert_eq!(label(cx, h, "view-new").as_deref(), Some("New"));
    let order = [
        "view-count",
        "view-search",
        "filter-menu-trigger",
        "display-menu-trigger",
        "view-list",
        "view-board",
        "view-timeline",
        "view-new",
    ];
    for pair in order.windows(2) {
        let (a, b) = (bounds(cx, h, pair[0]), bounds(cx, h, pair[1]));
        assert!(a.right() <= b.left(), "{} before {}", pair[0], pair[1]);
    }
    // One row: every control shares the header's centre line.
    let mid = |b: Bounds<Pixels>| b.center().y;
    let row = mid(bounds(cx, h, "view-new"));
    for id in &order[1..] {
        assert!(
            (mid(bounds(cx, h, id)) - row).abs() <= px(1.),
            "{id} on the row"
        );
    }
    // The view switch is icons: square segments.
    let seg = bounds(cx, h, "view-board");
    assert!(
        (seg.size.width - seg.size.height).abs() <= px(1.),
        "icon segment"
    );
}

#[gpui::test]
fn a_wide_header_words_filter_and_display(cx: &mut TestAppContext) {
    let h = mount(cx, three_one_done(), 900.);
    for id in ["filter-menu-trigger", "display-menu-trigger"] {
        let b = bounds(cx, h, id);
        assert!(b.size.width > b.size.height + px(8.), "{id} has its word");
    }
}

#[gpui::test]
fn under_576_px_filter_and_display_are_icons(cx: &mut TestAppContext) {
    let h = mount(cx, three_one_done(), 500.);
    for id in ["filter-menu-trigger", "display-menu-trigger"] {
        let b = bounds(cx, h, id);
        assert!(
            (b.size.width - b.size.height).abs() <= px(1.),
            "{id} is an icon"
        );
    }
    assert_eq!(
        label(cx, h, "filter-menu-trigger").as_deref(),
        Some("Filter"),
        "still named"
    );
}
