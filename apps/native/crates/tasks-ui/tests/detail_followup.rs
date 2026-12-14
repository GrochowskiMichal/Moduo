//! NV-12 follow-up contract (the detail region in `detail-rich` and `project-list-grouped`): the
//! crumb line stays pinned above the pane's scroller as React's header does
//! (`task-detail-header.tsx` sits outside the scroll box), and the task's files show as React's
//! attachment strip right under the description (`attachment-strip.tsx`: file tiles with the name
//! and size, the "+" tile once there are files). Looks only: opening a file is out of scope.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::detail_attachments::Attachment;
use moduo_tasks_ui::words::{format_bytes, Clock};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Bounds, Context, Entity, Pixels, TestAppContext,
    Window,
};

fn snapshot() -> Arc<Snapshot> {
    let t = Task {
        id: "t1".into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: "Redesign the pricing page".into(),
        position: "a".into(),
        number: Some(1),
        description: "Make the pricing page answer one question.".into(),
        ..Task::default()
    };
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![t]),
        buckets: Arc::new(vec![Bucket {
            id: "b1".into(),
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
            color: Some("blue".into()),
            archived_at: None,
            description: None,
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
    detail: Entity<TaskDetail>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(300.)).h(px(400.)).child(self.detail.clone())
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<TaskDetail>) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |_, cx| {
        let detail = cx.new(|_| TaskDetail::new(snapshot(), clock()));
        Host { detail }
    });
    let host = window.root(cx).unwrap();
    let detail = cx.update(|cx| host.read(cx).detail.clone());
    cx.update(|cx| {
        detail.update(cx, |d, cx| {
            d.on_edit(|_, _, _| {});
            d.set_task_key(Some("PAR".into()), cx);
            d.set_task(Some("t1".into()), cx);
        })
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), detail)
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Bounds<Pixels> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds()
    })
    .unwrap()
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn the_crumb_line_stays_above_the_scroller(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let handle = bounds(cx, h, "detail-handle");
    let scroller = bounds(cx, h, "detail-panel");
    // Outside the scroll box, so scrolling the body never takes "Website · PAR-1" away.
    assert!(
        handle.bottom() <= scroller.top(),
        "the crumbs sit above the scroller: {handle:?} vs {scroller:?}"
    );
    let title = bounds(cx, h, "detail-title");
    assert!(
        title.top() >= scroller.top(),
        "the title scrolls with the body"
    );
}

#[gpui::test]
fn the_tasks_files_show_as_tiles_under_the_description(cx: &mut TestAppContext) {
    let (h, detail) = mount(cx);
    assert!(
        label(cx, h, "detail-attachments").is_none(),
        "no files, no strip (the \"+\" waits for files, MOD-115)"
    );
    cx.update(|cx| {
        detail.update(cx, |d, cx| {
            d.set_attachments(
                "t1",
                vec![
                    Attachment {
                        id: "a1".into(),
                        file_name: "pricing-brief.pdf".into(),
                        mime: "application/pdf".into(),
                        size_bytes: 248_000,
                        preview: false,
                    },
                    Attachment {
                        id: "a2".into(),
                        file_name: "plan-cards.png".into(),
                        mime: "image/png".into(),
                        size_bytes: 412_000,
                        preview: false,
                    },
                ],
                cx,
            )
        })
    });
    cx.run_until_parked();
    assert_eq!(
        label(cx, h, "detail-attachments").as_deref(),
        Some("Attachments")
    );
    assert_eq!(
        label(cx, h, "detail-attachment-0").as_deref(),
        Some("Open pricing-brief.pdf")
    );
    assert_eq!(
        label(cx, h, "detail-attachment-1").as_deref(),
        Some("Open plan-cards.png")
    );
    assert_eq!(
        label(cx, h, "detail-attachments-add").as_deref(),
        Some("Add files")
    );
    // Right under the description, above the property rows.
    let strip = bounds(cx, h, "detail-attachments");
    let desc = bounds(cx, h, "detail-description");
    assert!(strip.top() >= desc.bottom(), "{strip:?} under {desc:?}");
    // Another task's files never show here.
    cx.update(|cx| detail.update(cx, |d, cx| d.set_attachments("t2", vec![], cx)));
    assert!(label(cx, h, "detail-attachment-0").is_some());
}

#[test]
fn file_sizes_read_as_the_web_writes_them() {
    // `formatBytes` (lib/uploads/errors.ts).
    assert_eq!(format_bytes(248_000), "242 KB");
    assert_eq!(format_bytes(412_000), "402 KB");
    assert_eq!(format_bytes(0), "0 KB");
    assert_eq!(format_bytes(300), "1 KB");
    assert_eq!(format_bytes(5 * 1024 * 1024 + 300_000), "5.3 MB");
    assert_eq!(format_bytes(150 * 1024 * 1024), "150 MB");
    assert_eq!(format_bytes(2 * 1024 * 1024 * 1024), "2 GB");
}
