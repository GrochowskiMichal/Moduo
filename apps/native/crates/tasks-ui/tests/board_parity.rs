//! NV-13 contract (AC10): the Board as React draws it (`task-board-view.tsx` :1042, :1195-1370,
//! `board-parts.tsx` :87-206, `task-card.tsx` :157-468, `item-card.tsx` :51-95). Columns are
//! `--board-col-w` wide with a header of mark, name, count and "+"; a folded column is a 32 px
//! button; a card leads with its status glyph and carries one meta line (date, counts, avatar);
//! lanes keep the column width. "You" resolves to your own member row: your initials, never "?".

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, ProjectStatus, Task};
use moduo_contracts::vocab::{PriorityLevel, TaskStatus, TaskStatusCategory};
use moduo_tasks_core::display::{BoardGroupBy, BoardLanes};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::TaskBoard;
use moduo_tasks_ui::detail::TaskDetail;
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

fn status(id: &str, category: TaskStatusCategory, name: &str) -> ProjectStatus {
    ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some("p1".into()),
        category,
        name: name.into(),
        position: 0.0,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn card(id: &str, position: &str, status_id: &str) -> Task {
    let (status, category) = match status_id {
        "s-backlog" => (TaskStatus::Todo, TaskStatusCategory::Backlog),
        "s-doing" => (TaskStatus::InProgress, TaskStatusCategory::InProgress),
        _ => (TaskStatus::Todo, TaskStatusCategory::Todo),
    };
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "p1".into(),
        title: format!("Card {id}"),
        position: position.into(),
        status,
        status_id: Some(status_id.into()),
        status_category: Some(category),
        ..Task::default()
    }
}

fn snapshot() -> Arc<Snapshot> {
    let mut t0 = card("t0", "a", "s-todo");
    t0.assignee_id = Some("u1".into());
    t0.priority = Some(PriorityLevel::High);
    t0.due_on = Some("2026-10-12".into());
    let mut t1 = card("t1", "b", "s-todo");
    t1.assignee_id = Some("u2".into());
    let mut comments = std::collections::HashMap::new();
    comments.insert("t0".to_string(), 2usize);
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![
            t0,
            t1,
            card("tb", "c", "s-backlog"),
            card("t2", "d", "s-doing"),
        ]),
        buckets: Arc::new(vec![bucket()]),
        statuses: Arc::new(vec![
            status("s-backlog", TaskStatusCategory::Backlog, "Backlog"),
            status("s-todo", TaskStatusCategory::Todo, "To do"),
            status("s-doing", TaskStatusCategory::InProgress, "In progress"),
            status("s-done", TaskStatusCategory::Done, "Done"),
        ]),
        comment_counts: Arc::new(comments),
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

fn people() -> Vec<(String, String)> {
    vec![
        ("u1".into(), "Pat Morgan".into()),
        ("u2".into(), "Ana Kowalska".into()),
    ]
}

struct BoardHost {
    board: Entity<TaskBoard>,
}

impl Render for BoardHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.board.clone())
    }
}

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<TaskBoard>) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let board = cx.new(|cx| {
            let mut b = TaskBoard::new(snap, clock());
            b.set_place("p1", cx);
            b.set_people(people(), cx);
            b
        });
        BoardHost { board }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let board = window.update(cx, |h, _, _| h.board.clone()).unwrap();
    (window.into(), board)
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

#[gpui::test]
fn columns_take_the_board_width_and_a_header_with_count_and_add(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    let col = token_px(cx, Token::BoardColW);
    assert_eq!(bounds(cx, h, "colcell-s-todo").size.width, col);
    assert_eq!(label(cx, h, "col-s-todo-count").as_deref(), Some("2"));
    assert_eq!(
        label(cx, h, "col-s-todo-add").as_deref(),
        Some("Add a task to To do")
    );
    assert!(label(cx, h, "col-s-todo-mark").is_some(), "the status mark");
}

#[gpui::test]
fn a_folded_column_is_a_small_button_with_its_count(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    assert_eq!(
        label(cx, h, "col-s-backlog-toggle").as_deref(),
        Some("Backlog, 1 task, unfold")
    );
    assert_eq!(bounds(cx, h, "col-s-backlog-toggle").size.width, px(32.));
}

#[gpui::test]
fn a_card_leads_with_its_glyph_and_carries_its_meta_and_your_initials(cx: &mut TestAppContext) {
    let (h, _) = mount(cx);
    assert_eq!(label(cx, h, "card-t0-glyph").as_deref(), Some("To do"));
    assert!(label(cx, h, "card-t0-date").is_some(), "the due date");
    assert_eq!(
        label(cx, h, "card-t0-comments").as_deref(),
        Some("2 comments")
    );
    assert_eq!(
        label(cx, h, "card-t0-assignee").as_deref(),
        Some("Assignee: Pat Morgan")
    );
    assert_eq!(label(cx, h, "card-t0-face-initials").as_deref(), Some("PM"));
    assert_eq!(label(cx, h, "card-t1-face-initials").as_deref(), Some("AK"));
}

#[gpui::test]
fn lanes_keep_the_column_width_under_a_lane_header(cx: &mut TestAppContext) {
    let (h, board) = mount(cx);
    board.update(cx, |b, cx| {
        b.set_display(BoardGroupBy::Status, BoardLanes::Priority, cx)
    });
    cx.run_until_parked();
    assert!(label(cx, h, "lane-high")
        .unwrap_or_default()
        .starts_with("High"));
    let col = token_px(cx, Token::BoardColW);
    assert_eq!(bounds(cx, h, "lane-high-col-s-todo").size.width, col);
}

struct DetailHost {
    detail: Entity<TaskDetail>,
}

impl Render for DetailHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(420.)).h(px(800.)).child(self.detail.clone())
    }
}

#[gpui::test]
fn the_details_assignee_you_shows_your_initials(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let detail = cx.new(|cx| {
            let mut d = TaskDetail::new(snap, clock());
            d.set_people(people(), cx);
            d.set_task(Some("t0".into()), cx);
            d
        });
        DetailHost { detail }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    assert_eq!(
        label(cx, h, "detail-assignee-face-initials").as_deref(),
        Some("PM")
    );
}
