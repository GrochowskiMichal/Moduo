//! NV-14 contract (AC11): the Timeline as React draws it (`timeline-toolbar.tsx` :33-82,
//! `timeline-header.tsx` :102-207, `timeline-canvas-parts.tsx` :20-45, `timeline-row.tsx` :208-513,
//! `task-timeline-view.tsx` :734-880). The toolbar is "No date · n" on the left and Today with the
//! zoom's segmented control on the right; the name column is 280 px; the header's two tiers are
//! --ctrl-h-xs each with the Today pill on top; a project or task row is --row-h, a section
//! --row-h-sm; a task's name carries its assignee's face; a task's point is a 12 px circle.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Section, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_view::{TimelineItemKind, TimelineView};
use moduo_tasks_ui::words::Clock;
use moduo_tokens::Token;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Bounds, Context, Entity, Pixels, TestAppContext,
    Window,
};

fn bucket() -> Bucket {
    Bucket {
        id: "p1".into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Mobile app".into(),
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

fn task(id: &str, position: &str, due: Option<&str>, section: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: position.into(),
        status: TaskStatus::Todo,
        due_on: due.map(str::to_string),
        section_id: Some(section.map(str::to_string)),
        assignee_id: Some("u1".into()),
        ..Task::default()
    }
}

fn snapshot() -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![
            task("t0", "a", Some("2026-10-12"), None),
            task("t1", "b", Some("2026-10-14"), Some("s1")),
            task("t2", "c", None, None),
        ]),
        buckets: Arc::new(vec![bucket()]),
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
    view: Entity<TimelineView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1100.)).h(px(760.)).child(self.view.clone())
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<TimelineView>) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let view = cx.new(|cx| {
            let mut v = TimelineView::new(snap, clock());
            v.set_place("p1", cx);
            v.set_people(vec![("u1".into(), "Pat Morgan".into())], cx);
            v.set_selected_task(Some("t0".into()), cx);
            v
        });
        Host { view }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let view = window.update(cx, |h, _, _| h.view.clone()).unwrap();
    (window.into(), view)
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

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Bounds<Pixels> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds()
    })
    .unwrap()
}

fn token_px(cx: &mut TestAppContext, t: Token) -> Pixels {
    cx.update(|cx| moduo_ui::theme::px(cx, t))
}

fn key_of(cx: &mut TestAppContext, view: &Entity<TimelineView>, kind: TimelineItemKind) -> String {
    cx.update(|cx| {
        view.read(cx)
            .rows()
            .iter()
            .find(|r| r.kind == kind)
            .map(|r| r.key.clone())
            .expect("a row of that kind")
    })
}

#[gpui::test]
fn the_toolbar_has_no_date_on_the_left_and_today_and_the_zoom_on_the_right(
    cx: &mut TestAppContext,
) {
    let (h, _) = mount(cx);
    assert_eq!(
        label(cx, h, "timeline-no-date").as_deref(),
        Some("No date · 1")
    );
    assert_eq!(label(cx, h, "timeline-zoom").as_deref(), Some("Month"));
    let sm = token_px(cx, Token::CtrlHSm);
    let no_date = bounds(cx, h, "timeline-no-date");
    let today = bounds(cx, h, "timeline-today-button");
    let zoom = bounds(cx, h, "timeline-zoom");
    assert_eq!(no_date.size.height, sm);
    assert_eq!(today.size.height, sm);
    assert!(no_date.right() < today.left(), "No date sits left of Today");
    assert!(today.right() <= zoom.left(), "Today sits left of the zoom");
}

#[gpui::test]
fn the_name_column_is_280_px_and_the_header_two_xs_tiers_with_the_today_pill(
    cx: &mut TestAppContext,
) {
    let (h, _) = mount(cx);
    assert_eq!(bounds(cx, h, "timeline-names").size.width, px(280.));
    let xs = token_px(cx, Token::CtrlHXs);
    assert_eq!(bounds(cx, h, "timeline-tier-top").size.height, xs);
    assert_eq!(bounds(cx, h, "timeline-tier-bottom").size.height, xs);
    assert_eq!(
        label(cx, h, "timeline-today-pill").as_deref(),
        Some("Today")
    );
}

#[gpui::test]
fn rows_take_the_row_heights_and_a_task_carries_its_face(cx: &mut TestAppContext) {
    let (h, view) = mount(cx);
    let row = token_px(cx, Token::RowH);
    let row_sm = token_px(cx, Token::RowHSm);
    let project = key_of(cx, &view, TimelineItemKind::Project);
    let section = key_of(cx, &view, TimelineItemKind::Section);
    let task = key_of(cx, &view, TimelineItemKind::Task);
    assert_eq!(
        bounds(cx, h, &format!("timeline-row-{project}"))
            .size
            .height,
        row
    );
    assert_eq!(
        bounds(cx, h, &format!("timeline-row-{section}"))
            .size
            .height,
        row_sm
    );
    assert_eq!(
        bounds(cx, h, &format!("timeline-row-{task}")).size.height,
        row
    );
    assert_eq!(
        label(cx, h, &format!("timeline-row-{task}-face-initials")).as_deref(),
        Some("PM")
    );
}

#[gpui::test]
fn a_point_is_a_12_px_circle(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let icon = token_px(cx, Token::IconXs);
    let m = bounds(cx, h, "timeline-mark-t0");
    assert_eq!(m.size.width, icon);
    assert_eq!(m.size.height, icon);
}
