//! NV-15 contract (AC12): Focus as React draws it (`focus-view.tsx` :140, `focus-now-card.tsx`
//! :126-330, `focus-up-next.tsx` :39). The header is the place's title with its ⋯; the Now card is
//! a bordered card in a max-w-2xl column: a quiet line (project · Due · files · priority) with
//! Start on the right, the title, the folded description and "Show more", "Subtasks 1/3" over
//! --row-h rows, and Done ⏎ · Skip S · Hand off W. Up next is "Up next · n" over numbered
//! --row-h rows, a project line where the project changes, its row actions as icons.

#![allow(dead_code)]

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task, TaskQueueEntry};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::focus_view::FocusView;
use moduo_tasks_ui::words::Clock;
use moduo_tokens::Token;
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

fn task(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: bucket.into(),
        title: format!("Task {id}"),
        position: id.into(),
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

fn sub(id: &str, done: bool) -> Task {
    Task {
        parent_id: Some("t0".into()),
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
        ..task(id, "b1")
    }
}

fn entry(task_id: &str, position: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("q-{task_id}"),
        workspace_id: "w".into(),
        user_id: "u1".into(),
        task_id: task_id.into(),
        position: position.into(),
        queued_at: String::new(),
        updated_at: String::new(),
    }
}

fn snapshot() -> Arc<Snapshot> {
    let now = Task {
        title: "Redesign the pricing page".into(),
        due_date: Some("2026-10-12T00:00:00.000Z".into()),
        priority: Some(PriorityLevel::High),
        description: (1..=14)
            .map(|i| format!("Line {i} of a long description"))
            .collect::<Vec<_>>()
            .join("\n"),
        ..task("t0", "b1")
    };
    let mut attachments = std::collections::HashMap::new();
    attachments.insert("t0".to_string(), 2);
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![
            now,
            sub("s1", true),
            sub("s2", false),
            sub("s3", false),
            task("t1", "b1"),
            task("t2", "b2"),
        ]),
        buckets: Arc::new(vec![bucket("b1", "Website"), bucket("b2", "Mobile app")]),
        queue: Arc::new(vec![entry("t0", "a"), entry("t1", "b"), entry("t2", "c")]),
        attachment_counts: Arc::new(attachments),
        ..Snapshot::default()
    })
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(13, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

struct Host {
    view: Entity<FocusView>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(800.)).child(self.view.clone())
    }
}

fn mount(cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let s = snapshot();
    let window = cx.add_window(move |_, cx| Host {
        view: cx.new(|_| FocusView::new(s, clock())),
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    window.into()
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

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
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

#[gpui::test]
fn the_header_is_the_title_and_its_options(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert_eq!(label(cx, h, "focus-title").as_deref(), Some("Focus"));
    assert!(shown(cx, h, "focus-options"), "the header's ⋯");
    let title = bounds(cx, h, "focus-title");
    let card = bounds(cx, h, "focus-now");
    assert!(title.bottom() <= card.top(), "the title sits over the card");
}

#[gpui::test]
fn the_now_card_is_a_max_2xl_column_with_its_quiet_line_and_start(cx: &mut TestAppContext) {
    let h = mount(cx);
    let card = bounds(cx, h, "focus-now");
    // max-w-2xl: 42rem, centred in the 900 px host.
    assert_eq!(card.size.width, px(672.));
    assert_eq!(card.left(), px(114.));
    assert_eq!(
        label(cx, h, "focus-now-meta").as_deref(),
        Some("Website · Due Mon · 2 files · High priority")
    );
    let sm = token_px(cx, Token::CtrlHSm);
    assert_eq!(bounds(cx, h, "focus-now-meta").size.height, sm);
    assert_eq!(bounds(cx, h, "focus-start").size.height, sm);
    assert_eq!(
        label(cx, h, "focus-start").as_deref(),
        Some("Start · Per task")
    );
    assert_eq!(
        label(cx, h, "focus-now").as_deref(),
        Some("Redesign the pricing page")
    );
}

#[gpui::test]
fn the_description_folds_at_nine_rem_with_show_more(cx: &mut TestAppContext) {
    let h = mount(cx);
    let d = bounds(cx, h, "focus-description");
    // max-h-36.
    assert_eq!(d.size.height, px(144.));
    assert_eq!(
        label(cx, h, "focus-description-more").as_deref(),
        Some("Show more")
    );
}

#[gpui::test]
fn subtasks_read_done_of_all_over_row_high_rows(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert_eq!(
        label(cx, h, "focus-subtasks").as_deref(),
        Some("Subtasks 1/3")
    );
    let row = token_px(cx, Token::RowH);
    for id in ["s1", "s2", "s3"] {
        assert_eq!(
            bounds(cx, h, &format!("focus-subtask-{id}")).size.height,
            row
        );
    }
}

#[gpui::test]
fn done_skip_and_hand_off_are_small_buttons_with_their_keys(cx: &mut TestAppContext) {
    let h = mount(cx);
    let sm = token_px(cx, Token::CtrlHSm);
    for id in ["focus-done", "focus-skip", "focus-hand-off-btn"] {
        assert_eq!(bounds(cx, h, id).size.height, sm, "{id}");
    }
    for id in ["focus-done-key", "focus-skip-key", "focus-hand-off-key"] {
        assert!(shown(cx, h, id), "{id}");
    }
}

#[gpui::test]
fn up_next_is_numbered_rows_with_a_line_where_the_project_changes(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert_eq!(
        label(cx, h, "focus-up-next").as_deref(),
        Some("Up next · 2")
    );
    let row = token_px(cx, Token::RowH);
    assert_eq!(bounds(cx, h, "focus-next-t1").size.height, row);
    assert_eq!(label(cx, h, "focus-next-t1-number").as_deref(), Some("1"));
    assert_eq!(label(cx, h, "focus-next-t2-number").as_deref(), Some("2"));
    assert_eq!(label(cx, h, "focus-divider-b1").as_deref(), Some("Website"));
    assert_eq!(
        label(cx, h, "focus-divider-b2").as_deref(),
        Some("Mobile app")
    );
    // The row's actions are React's two icons, not words.
    assert!(shown(cx, h, "focus-next-t1-promote"));
    assert!(shown(cx, h, "focus-next-t1-remove"));
    assert!(!shown(cx, h, "focus-next-t1-up"));
    assert!(!shown(cx, h, "focus-next-t1-down"));
}
