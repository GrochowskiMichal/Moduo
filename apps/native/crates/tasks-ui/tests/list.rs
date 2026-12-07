//! NT-13 contract: the All place as a flat, read-only, virtualised list (AC7, its part). The
//! React host is `apps/app/src/features/tasks/ui/task-list-view.tsx` (the virtual stack) and
//! `task-row.tsx` / `row-facts.ts` (a row draws from its facts). No TS case maps one to one:
//! these are the brief's three named cases.
//!
//! The trap: GPUI redraws the whole list entity on `cx.notify()`, so a row must be a plain element
//! built from facts that are kept per task while the task is the same; a changed task rebuilds
//! its own facts only.

use std::collections::HashMap;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::facts::Glyph;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::{TestQueryExt as _, TestWindowExt as _};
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
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.list.clone())
    }
}

fn mount(cx: &mut TestAppContext, snap: Arc<Snapshot>) -> (AnyWindowHandle, Entity<TaskList>) {
    cx.update(moduo_ui::init);
    let list = cx.new(|_| TaskList::new(snap, clock()));
    let l = list.clone();
    let window = cx.add_window(move |_, _| Host { list: l });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), list)
}

fn frame(cx: &mut TestAppContext, h: AnyWindowHandle) {
    cx.update_window(h, |_, w, cx| w.render_frame(cx)).unwrap();
}

#[gpui::test]
fn ten_thousand_rows_build_only_what_is_visible(cx: &mut TestAppContext) {
    let (h, list) = mount(cx, snapshot((0..10_000).map(task).collect()));
    frame(cx, h);
    let built = list.read_with(cx, |l, _| l.rows_built());
    assert!(built > 0 && built < 120, "built {built} rows of 10,000");
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-t0").is_some(), "the first row is drawn");
        assert!(
            w.try_find("task-t9999").is_none(),
            "the last row is not built"
        );
    })
    .unwrap();
}

#[gpui::test]
fn a_row_shows_glyph_title_project_date_and_counts_from_its_facts(cx: &mut TestAppContext) {
    let mut t = task(1);
    t.title = "Write the brief".into();
    t.due_date = Some(
        date(2026, 10, 9)
            .at(0, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap()
            .timestamp()
            .to_string(),
    );
    let mut done = task(2);
    done.parent_id = Some("t1".into());
    done.status = moduo_contracts::vocab::TaskStatus::Done;
    let mut open = task(3);
    open.parent_id = Some("t1".into());
    let mut snap = (*snapshot(vec![t, done, open])).clone();
    snap.comment_counts = Arc::new(HashMap::from([("t1".to_string(), 3)]));
    snap.attachment_counts = Arc::new(HashMap::from([("t1".to_string(), 2)]));
    let (h, list) = mount(cx, Arc::new(snap));
    frame(cx, h);
    let facts = list
        .read_with(cx, |l, _| l.facts_of("t1"))
        .expect("facts for t1");
    assert_eq!(facts.glyph, Glyph::Todo);
    assert_eq!(facts.title.as_ref(), "Write the brief");
    // All groups by project: the header names it, the row doesn't (`showBucketPill`, NV-10).
    assert_eq!(facts.project.as_deref(), None);
    assert_eq!(facts.date.as_ref().map(|d| d.label.as_str()), Some("Today"));
    assert_eq!((facts.comments, facts.attachments), (3, 2));
    assert_eq!(facts.progress, Some((1, 2)));
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-t1-glyph").is_some(), "the status glyph");
        assert!(w.try_find("task-t1-title").is_some(), "the title");
        assert!(
            w.try_find_by_label("Project: Acme rebrand").is_none(),
            "the project is the group's"
        );
        assert!(w.try_find_by_label("Due Oct 9").is_some(), "the date");
        assert!(
            w.try_find_by_label("3 comments").is_some(),
            "the comment count"
        );
        assert!(w.try_find_by_label("2 files").is_some(), "the file count");
        assert!(
            w.try_find_by_label("1 of 2 subtasks done").is_some(),
            "the subtask count"
        );
    })
    .unwrap();
}

#[gpui::test]
fn a_changed_task_redraws_its_row_only(cx: &mut TestAppContext) {
    let tasks: Vec<Task> = (0..50).map(task).collect();
    let (h, list) = mount(cx, snapshot(tasks.clone()));
    frame(cx, h);
    let before = list.read_with(cx, |l, _| l.facts_built());
    let mut next = tasks;
    next[7].title = "Renamed".into();
    list.update(cx, |l, cx| l.set_snapshot(snapshot(next), cx));
    frame(cx, h);
    let after = list.read_with(cx, |l, _| l.facts_built());
    assert_eq!(
        after - before,
        1,
        "only the changed task's facts are rebuilt"
    );
    let renamed = list.read_with(cx, |l, _| l.facts_of("t7")).unwrap();
    assert_eq!(renamed.title.as_ref(), "Renamed");
}

/// NT-14 (AC7, its part): the list shows each place. The centre reads the place
/// (`plan-body.tsx` cases :111-197): the Inbox, a project, My tasks and All list their rows;
/// Focus and Upcoming bring their own content later (NT-40, NT-36) and list nothing here.
#[gpui::test]
fn each_place_shows_its_rows(cx: &mut TestAppContext) {
    let mut inbox = bucket("inbox-b", "Inbox");
    inbox.is_system = true;
    let in_inbox = Task {
        bucket_id: "inbox-b".into(),
        ..task(1)
    };
    let mine = Task {
        assignee_id: Some("u1".into()),
        ..task(2)
    };
    let theirs = Task {
        assignee_id: Some("u2".into()),
        bucket_id: "b2".into(),
        ..task(3)
    };
    let mut snap = (*snapshot(vec![in_inbox, mine, theirs])).clone();
    snap.buckets = Arc::new(vec![
        inbox,
        bucket("b1", "Acme rebrand"),
        bucket("b2", "Ops"),
    ]);
    let snap = Arc::new(snap);
    let rows = |place: &str| -> Vec<String> {
        moduo_tasks_ui::list::place_tasks(&snap, place)
            .into_iter()
            .map(|t| t.id)
            .collect()
    };
    assert_eq!(rows("inbox"), ["t1"]);
    assert_eq!(rows("b1"), ["t2"]);
    assert_eq!(rows("b2"), ["t3"]);
    assert_eq!(rows("mine"), ["t2"]);
    assert_eq!(
        rows("all"),
        ["t2", "t3"],
        "All leaves the Inbox out (NV-20)"
    );
    assert!(rows("today").is_empty() && rows("upcoming").is_empty());

    let (h, list) = mount(cx, snap.clone());
    list.update(cx, |l, cx| l.set_place("b2", cx));
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        assert!(
            w.try_find("task-t3").is_some(),
            "the project's row is drawn"
        );
        assert!(
            w.try_find("task-t1").is_none(),
            "another place's row is not"
        );
    })
    .unwrap();
}
