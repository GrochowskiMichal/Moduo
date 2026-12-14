//! NV-18 contract (AC14): the full page matches `task-full-page.tsx` and `task-detail-panel.tsx`'s
//! page layout. The page header carries the task's actions after a separator (Focus, ⤡ Back to
//! the panel, ⋯) and the details drop the pane's "Details ▾" row; the description never folds.
//! The pixels are judged by `bun run parity --scene full-page`; these pin the structure.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task, TaskQueueEntry};
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::detail_header::HeaderIntent;
use moduo_tasks_ui::full_page::TaskFullPage;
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
        color: Some("blue".into()),
        archived_at: None,
        description: None,
    }
}

/// PAR-1's shape: in progress, mine, high priority, due, high energy, two tags.
fn snapshot(queued: bool) -> Arc<Snapshot> {
    let t = Task {
        id: "t1".into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: "Redesign the pricing page".into(),
        position: "a".into(),
        number: Some(1),
        // Twelve lines: past the pane's fold.
        description: (1..=12)
            .map(|i| format!("Line {i}"))
            .collect::<Vec<_>>()
            .join("\n"),
        priority: Some(PriorityLevel::High),
        energy_level: Some(EnergyLevel::High),
        ..Task::default()
    };
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![t]),
        buckets: Arc::new(vec![bucket("b1", "Website")]),
        queue: Arc::new(if queued {
            vec![TaskQueueEntry {
                id: "q1".into(),
                workspace_id: "w".into(),
                user_id: "u1".into(),
                task_id: "t1".into(),
                position: "a".into(),
                queued_at: String::new(),
                updated_at: String::new(),
            }]
        } else {
            vec![]
        }),
        ..Snapshot::default()
    })
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: false,
    }
}

struct Host {
    page: Entity<TaskFullPage>,
    detail: Entity<TaskDetail>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(800.)).child(self.page.clone())
    }
}

type Log<T> = Rc<RefCell<Vec<T>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Log<HeaderIntent>) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |_, cx| {
        let detail = cx.new(|_| TaskDetail::new(snapshot(false), clock()));
        let d2 = detail.clone();
        let d3 = detail.clone();
        let page = cx.new(|cx| {
            let mut p = TaskFullPage::new("List · Website", vec!["t1".into(), "t2".into()], "t1");
            p.set_body(Some(detail.into()), cx);
            p.set_actions(Some(Rc::new(move |_, cx| d2.read(cx).page_actions(cx))));
            p
        });
        Host { page, detail: d3 }
    });
    let host = window.root(cx).unwrap();
    let intents: Log<HeaderIntent> = Default::default();
    let i2 = intents.clone();
    cx.update(|cx| {
        host.read(cx).detail.clone().update(cx, |d, cx| {
            d.on_header(move |i, _, _| i2.borrow_mut().push(i));
            d.set_task_key(Some("PAR".into()), cx);
            d.set_page(true, cx);
            d.set_task(Some("t1".into()), cx);
        })
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), intents)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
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
fn the_page_drops_the_panes_title_row(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    assert!(
        label(cx, h, "detail-panel-view").is_none(),
        "no Details ▾ on the page"
    );
    assert!(
        label(cx, h, "detail-open-page").is_none(),
        "no ⤢ on the page"
    );
    assert_eq!(label(cx, h, "detail-handle").as_deref(), Some("Copy PAR-1"));
}

#[gpui::test]
fn the_page_header_ends_in_the_tasks_actions(cx: &mut TestAppContext) {
    let (h, intents) = mount(cx);
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("1 of 2")
    );
    assert_eq!(
        label(cx, h, "detail-focus").as_deref(),
        Some("Add to Focus")
    );
    assert_eq!(
        label(cx, h, "detail-close-page").as_deref(),
        Some("Back to the panel")
    );
    assert_eq!(label(cx, h, "detail-more").as_deref(), Some("More actions"));
    act(cx, h, |w, cx| w.click("detail-close-page", cx));
    assert_eq!(*intents.borrow(), vec![HeaderIntent::ClosePage]);
}

#[gpui::test]
fn the_description_never_folds_on_the_page(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    assert!(label(cx, h, "detail-description").is_some());
    assert!(label(cx, h, "detail-description-more").is_none());
    assert!(label(cx, h, "detail-description-less").is_none());
}
