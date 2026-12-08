//! NV-11 contract (AC9, top part): the detail pane's top matches React. The "Details ▾" title row
//! with Add to Focus, Open full page and ⋯ (`right-panel.tsx`, `task-detail-header.tsx`), the
//! breadcrumb with the task's handle at its end, the title beside its CompleteToggle
//! (`task-detail-panel.tsx`), property values with their icons, tags as chips with a "+", and
//! "Save as template…" inside ⋯. The pixels are judged by `bun run parity --scene
//! project-list-grouped` (the detail region); these pin the structure.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Tag, TagLink, Task, TaskQueueEntry};
use moduo_contracts::vocab::{EnergyLevel, PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::detail_header::HeaderIntent;
use moduo_tasks_ui::edit::TaskEdit;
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

fn tag(id: &str, name: &str, color: &str) -> Tag {
    Tag {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
        color: Some(color.into()),
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
    }
}

fn link(tag_id: &str, task_id: &str) -> TagLink {
    TagLink {
        id: format!("{tag_id}-{task_id}"),
        workspace_id: "w".into(),
        tag_id: tag_id.into(),
        entity_type: "task".into(),
        entity_id: task_id.into(),
        created_at: String::new(),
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
        assignee_id: Some("u1".into()),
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
        tags: Arc::new(vec![
            tag("g1", "design", "purple"),
            tag("g2", "frontend", "blue"),
        ]),
        tag_links: Arc::new(vec![link("g1", "t1"), link("g2", "t1")]),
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
    detail: Entity<TaskDetail>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(280.)).h(px(800.)).child(self.detail.clone())
    }
}

type Log<T> = Rc<RefCell<Vec<T>>>;

fn mount(
    cx: &mut TestAppContext,
    snap: Arc<Snapshot>,
) -> (AnyWindowHandle, Log<HeaderIntent>, Log<TaskEdit>) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(move |_, cx| {
        let detail = cx.new(|_| TaskDetail::new(snap, clock()));
        Host { detail }
    });
    let host = window.root(cx).unwrap();
    let (intents, edits): (Log<HeaderIntent>, Log<TaskEdit>) = Default::default();
    let (i2, e2) = (intents.clone(), edits.clone());
    cx.update(|cx| {
        host.read(cx).detail.clone().update(cx, |d, cx| {
            d.on_header(move |i, _, _| i2.borrow_mut().push(i));
            d.on_edit(move |e, _, _| e2.borrow_mut().push(e));
            d.set_task_key(Some("PAR".into()), cx);
            d.set_task(Some("t1".into()), cx);
        })
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), intents, edits)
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
fn the_title_row_is_details_with_focus_full_page_and_more(cx: &mut TestAppContext) {
    let (h, intents, _) = mount(cx, snapshot(false));
    assert_eq!(
        label(cx, h, "detail-panel-view").as_deref(),
        Some("Panel view: Details")
    );
    assert_eq!(
        label(cx, h, "detail-focus").as_deref(),
        Some("Add to Focus")
    );
    assert_eq!(
        label(cx, h, "detail-open-page").as_deref(),
        Some("Open full page")
    );
    assert_eq!(label(cx, h, "detail-more").as_deref(), Some("More actions"));
    act(cx, h, |w, cx| w.click("detail-focus", cx));
    act(cx, h, |w, cx| w.click("detail-open-page", cx));
    assert_eq!(
        *intents.borrow(),
        vec![
            HeaderIntent::ToggleFocus {
                id: "t1".into(),
                queued: false
            },
            HeaderIntent::OpenPage { id: "t1".into() },
        ]
    );
}

#[gpui::test]
fn a_queued_task_says_in_focus(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, snapshot(true));
    assert_eq!(label(cx, h, "detail-focus").as_deref(), Some("In Focus"));
}

#[gpui::test]
fn save_as_template_lives_in_more(cx: &mut TestAppContext) {
    let (h, intents, _) = mount(cx, snapshot(false));
    assert!(
        label(cx, h, "detail-save-template").is_none(),
        "not on the pane"
    );
    act(cx, h, |w, cx| w.click("detail-more", cx));
    act(cx, h, |w, cx| w.click("detail-save-template", cx));
    assert_eq!(
        *intents.borrow(),
        vec![HeaderIntent::SaveAsTemplate { id: "t1".into() }]
    );
}

#[gpui::test]
fn the_crumb_line_ends_in_the_handle(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, snapshot(false));
    assert_eq!(
        label(cx, h, "detail-project").as_deref(),
        Some("Project: Website")
    );
    assert_eq!(label(cx, h, "detail-handle").as_deref(), Some("Copy PAR-1"));
}

#[gpui::test]
fn the_title_has_its_complete_toggle(cx: &mut TestAppContext) {
    let (h, _, edits) = mount(cx, snapshot(false));
    act(cx, h, |w, cx| w.click("detail-complete", cx));
    assert_eq!(
        *edits.borrow(),
        vec![TaskEdit::Status {
            id: "t1".into(),
            target: StatusTarget::Category(TaskStatusCategory::Done),
        }]
    );
}

#[gpui::test]
fn values_carry_their_icons(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, snapshot(false));
    for id in [
        "detail-status-icon",
        "detail-assignee-avatar",
        "detail-priority-icon",
        "detail-due-icon",
        "detail-energy-icon",
    ] {
        assert!(label(cx, h, id).is_some() || exists(cx, h, id), "{id}");
    }
}

fn exists(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

#[gpui::test]
fn tags_are_chips_with_a_plus(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, snapshot(false));
    assert_eq!(
        label(cx, h, "detail-tag-g1").as_deref(),
        Some("Tag: design")
    );
    assert_eq!(
        label(cx, h, "detail-tag-g2").as_deref(),
        Some("Tag: frontend")
    );
    assert_eq!(label(cx, h, "detail-tag-add").as_deref(), Some("Add tag"));
}

#[gpui::test]
fn the_add_line_names_a_few_and_counts_the_rest(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, snapshot(false));
    // React's words: "Add a property: Scheduled, Reminder, +3" at the panel's width.
    assert_eq!(label(cx, h, "detail-add-more").as_deref(), Some("+3"),);
}
