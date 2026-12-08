//! NV-15 contract (AC12): Upcoming as React draws it (`upcoming-view.tsx` grouping, `upcoming.ts`
//! `upcomingHeaderLine` / `upcomingWhen`, `task-list-parts.tsx` `ListGroupHeader`). A day's header is
//! its name and a quiet "· Fri, Oct 9 · 1" with no count; Earlier and Later show their count and no
//! "+", Earlier offers "Move all…"; a row's date says Upcoming's words ("due Today"); subtasks nest
//! only among Upcoming's own rows, and the title counts those rows.

#![allow(dead_code)]

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::facts::{row_facts, FactsInput};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Acme".into(),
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

fn plain(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

/// Due on `month`-`day`, 2026 (the clock is Fri Oct 9).
fn due(id: &str, month: i8, day: i8) -> Task {
    Task {
        due_date: Some(format!("2026-{month:02}-{day:02}T00:00:00.000Z")),
        ..plain(id)
    }
}

fn tasks() -> Vec<Task> {
    vec![
        due("late", 10, 6),
        due("today", 10, 9),
        due("parent", 10, 12),
        Task {
            parent_id: Some("parent".into()),
            ..plain("child")
        },
        due("far", 11, 20),
    ]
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
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(800.)).child(self.list.clone())
    }
}

fn mount(cx: &mut TestAppContext) -> AnyWindowHandle {
    cx.update(moduo_ui::init);
    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks()),
        buckets: Arc::new(vec![bucket("b1")]),
        ..Snapshot::default()
    });
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap, clock());
            l.set_place("upcoming", cx);
            l
        });
        Host { list }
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

#[gpui::test]
fn a_day_header_is_its_name_and_a_quiet_line_without_a_count(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert_eq!(label(cx, h, "group-today").as_deref(), Some("Today"));
    assert_eq!(
        label(cx, h, "group-today-sub").as_deref(),
        Some("· Fri, Oct 9 · 1")
    );
    assert!(!shown(cx, h, "group-today-count"));
    assert_eq!(label(cx, h, "group-day2").as_deref(), Some("Sun"));
    assert_eq!(label(cx, h, "group-day2-sub").as_deref(), Some("· Oct 11"));
    assert!(shown(cx, h, "group-today-add"));
}

#[gpui::test]
fn earlier_and_later_count_their_work_and_take_no_new_task(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert_eq!(label(cx, h, "group-earlier-count").as_deref(), Some("1"));
    assert_eq!(label(cx, h, "group-later-count").as_deref(), Some("1"));
    assert!(!shown(cx, h, "group-earlier-add"));
    assert!(!shown(cx, h, "group-later-add"));
    assert_eq!(
        label(cx, h, "group-earlier-move-all").as_deref(),
        Some("Move all 1 earlier tasks")
    );
}

#[gpui::test]
fn a_row_says_upcomings_words_for_its_date(cx: &mut TestAppContext) {
    let h = mount(cx);
    assert_eq!(label(cx, h, "today-when").as_deref(), Some("due Today"));
    assert_eq!(label(cx, h, "late-when").as_deref(), Some("Oct 6 · late"));
    assert_eq!(label(cx, h, "parent-when").as_deref(), Some("due Mon"));
}

#[gpui::test]
fn subtasks_nest_only_among_upcomings_rows_and_the_title_counts_the_rows(cx: &mut TestAppContext) {
    let h = mount(cx);
    // The undated subtask isn't Upcoming's: no chevron on its parent, and not counted.
    assert!(!shown(cx, h, "parent-expand"));
    assert_eq!(label(cx, h, "view-count").as_deref(), Some("4"));
}

#[test]
fn a_views_own_date_words_replace_the_rows_label() {
    let t = due("x", 10, 9);
    let input = FactsInput {
        when: Some("due 5:00 PM".into()),
        ..FactsInput::default()
    };
    let f = row_facts(&t, &input, &clock());
    assert_eq!(f.date.map(|d| d.label).as_deref(), Some("due 5:00 PM"));
}
