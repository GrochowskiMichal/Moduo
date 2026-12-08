//! NV-10 contract (specs/native-visual-parity.md, AC8): the List draws what `task-row.tsx`,
//! `task-row-cells.tsx`, `task-meta.tsx` and `task-list-parts.tsx` draw. My tasks groups by
//! status with each header's status mark and "+"; Display hides completed tasks behind one
//! "N completed · Show" line at the list's end; a project ends with "+ Add section"; the Inbox
//! says who sees it under the header and where each task came from; the project's name shows only
//! where the scope doesn't imply it; the counts, the assignee's avatar and the Focus mark sit at
//! the row's end; a scope that nests subtasks reserves the expand gutter.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Tag, TagLink, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Bounds, Context, Entity, Pixels, TestAppContext,
    Window,
};

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: name.into(),
        is_system: system,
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

fn task(id: &str, bucket: &str, status: TaskStatus) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: bucket.into(),
        creator_id: "u1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        status,
        assignee_id: Some("u1".into()),
        ..Task::default()
    }
}

fn snapshot() -> Arc<Snapshot> {
    let mut sub = task("sub", "b1", TaskStatus::Todo);
    sub.parent_id = Some("open".into());
    let mut ana = task("ana", "b1", TaskStatus::Todo);
    ana.assignee_id = Some("u2".into());
    let mut from_ben = task("triage", "inbox", TaskStatus::Todo);
    from_ben.creator_id = "u3".into();
    from_ben.assignee_id = Some("u1".into());
    let tasks = vec![
        task("open", "b1", TaskStatus::Todo),
        task("going", "b1", TaskStatus::InProgress),
        task("done1", "b1", TaskStatus::Done),
        task("done2", "b1", TaskStatus::Done),
        sub,
        ana,
        from_ben,
    ];
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![
            bucket("inbox", "Inbox", true),
            bucket("b1", "Website", false),
        ]),
        tags: Arc::new(vec![Tag {
            id: "g1".into(),
            workspace_id: "w".into(),
            owner_id: "u1".into(),
            name: "design".into(),
            color: None,
            created_at: String::new(),
            updated_at: String::new(),
            deleted_at: None,
        }]),
        tag_links: Arc::new(vec![TagLink {
            id: "l1".into(),
            workspace_id: "w".into(),
            tag_id: "g1".into(),
            entity_type: "task".into(),
            entity_id: "open".into(),
            created_at: String::new(),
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
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .w(px(1000.))
            .h(px(700.))
            .child(div().w(px(1000.)).h_full().child(self.list.clone()))
    }
}

fn mount(cx: &mut TestAppContext, place: &'static str) -> (AnyWindowHandle, Entity<TaskList>) {
    cx.update(moduo_ui::init);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap.clone(), clock());
            l.set_people(
                vec![
                    ("u1".into(), "Pat Morgan".into()),
                    ("u2".into(), "Ana Kowalska".into()),
                    ("u3".into(), "Ben Ortiz".into()),
                ],
                cx,
            );
            l.set_place(place, cx);
            l
        });
        Host { list }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let list = window.update(cx, |h, _, _| h.list.clone()).unwrap();
    let h: AnyWindowHandle = window.into();
    for _ in 0..2 {
        cx.update_window(h, |_, w, cx| w.render_frame(cx)).unwrap();
        cx.run_until_parked();
    }
    (h, list)
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn present(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

fn bounds(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Bounds<Pixels> {
    cx.update_window(h, move |_, w, cx| {
        w.render_frame(cx);
        w.find(id).bounds()
    })
    .unwrap()
}

#[gpui::test]
fn my_tasks_groups_by_status_with_each_headers_mark_and_add(cx: &mut TestAppContext) {
    let (h, list) = mount(cx, "mine");
    let folded = cx.update(|cx| list.read(cx).group_folded("In progress"));
    assert_eq!(folded, Some(false), "My tasks groups by status by default");
    assert!(present(cx, h, "group-in_progress-mark"), "the status mark");
    assert_eq!(
        label(cx, h, "group-in_progress-add").as_deref(),
        Some("Add a task to In progress")
    );
}

#[gpui::test]
fn completed_tasks_wait_behind_one_line_at_the_end(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "b1");
    assert!(
        !present(cx, h, "task-done1"),
        "Display hides completed tasks"
    );
    assert_eq!(
        label(cx, h, "list-completed").as_deref(),
        Some("2 completed, show")
    );
    // A project ends with "+ Add section", then the completed line.
    assert_eq!(
        label(cx, h, "list-add-section").as_deref(),
        Some("Add section")
    );
    assert!(bounds(cx, h, "list-add-section").bottom() <= bounds(cx, h, "list-completed").top());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.click("list-completed", cx);
    })
    .unwrap();
    cx.run_until_parked();
    assert!(present(cx, h, "task-done1"), "Show lists them");
}

#[gpui::test]
fn the_project_shows_only_where_the_scope_does_not_imply_it(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "b1");
    assert!(!present(cx, h, "task-open-project"), "a project's own rows");
    let (h, _) = mount(cx, "mine");
    assert_eq!(
        label(cx, h, "task-open-project").as_deref(),
        Some("Project: Website")
    );
}

#[gpui::test]
fn the_inbox_says_who_sees_it_and_where_a_task_came_from(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "inbox");
    assert_eq!(
        label(cx, h, "list-note").as_deref(),
        Some("Only you see your Inbox. File a task into a project or assign it, and it moves.")
    );
    assert_eq!(
        label(cx, h, "task-triage-source").as_deref(),
        Some("from Ben")
    );
    assert!(
        !present(cx, h, "task-triage-project"),
        "the Inbox is implied"
    );
}

#[gpui::test]
fn the_row_ends_with_counts_avatar_and_focus_mark(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "b1");
    assert_eq!(
        label(cx, h, "task-open-tags").as_deref(),
        Some("1 tag: design")
    );
    assert_eq!(
        label(cx, h, "task-ana-assignee").as_deref(),
        Some("Assignee: Ana Kowalska")
    );
    assert_eq!(
        label(cx, h, "task-open-queue").as_deref(),
        Some("Add to Focus")
    );
    // Counts, then the avatar, then the Focus mark, in that order.
    let tags = bounds(cx, h, "task-open-tags");
    let face = bounds(cx, h, "task-open-assignee");
    let queue = bounds(cx, h, "task-open-queue");
    assert!(tags.right() <= face.left() && face.right() <= queue.left());
}

#[gpui::test]
fn a_scope_that_nests_subtasks_reserves_the_expand_gutter(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, "b1");
    assert_eq!(
        label(cx, h, "task-open-expand").as_deref(),
        Some("Expand subtasks")
    );
    // A row without subtasks keeps the gutter, so the status glyphs line up.
    let a = bounds(cx, h, "task-open-glyph");
    let b = bounds(cx, h, "task-going-glyph");
    assert!((a.left() - b.left()).abs() < px(0.5));
}
