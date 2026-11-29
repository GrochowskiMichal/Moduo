//! NT-26 contract (AC10 its part): the pane's feed shows the activity trail and comments with All ·
//! Comments; runs of changes fold between comments; a composer posts, and my comments edit and
//! delete; the thread re-reads when the store sees a comment of this task change. React:
//! `task-feed.tsx`, `feed.ts`. No @mention menu (on purpose).

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::{CursorNext, OpenDue, OpenSchedule, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, Context, Entity, KeyBinding, TestAppContext, Window,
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
    detail: Entity<TaskDetail>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .w(px(1400.))
            .h(px(800.))
            .child(div().w(px(900.)).h_full().child(self.list.clone()))
            .child(div().w(px(500.)).h_full().child(self.detail.clone()))
    }
}

fn mount(cx: &mut TestAppContext, snap: Arc<Snapshot>) -> (AnyWindowHandle, Entity<Host>) {
    cx.update(moduo_ui::init);
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("j", CursorNext, Some(&p)),
            KeyBinding::new("s", OpenSchedule, Some(&p)),
            KeyBinding::new("d", OpenDue, Some(&p)),
        ]);
    });
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap.clone(), clock()));
        let detail = cx.new(|_| TaskDetail::new(snap, clock()));
        Host { list, detail }
    });
    let host = window.root(cx).unwrap();
    let h = host.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| {
                    h.list.update(cx, |l, cx| l.set_cursor(id.clone(), cx));
                    h.detail.update(cx, |d, cx| d.set_task(id, cx));
                });
            })
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host)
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

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tasks_core::change::TaskChange;

type Log = Rc<RefCell<Vec<TaskEdit>>>;

fn edits(cx: &mut TestAppContext, host: &Entity<Host>) -> Log {
    let log: Log = Rc::default();
    let (l1, l2) = (log.clone(), log.clone());
    cx.update(|cx| {
        let (list, detail) = {
            let h = host.read(cx);
            (h.list.clone(), h.detail.clone())
        };
        detail.update(cx, |d, _| d.on_edit(move |e, _, _| l1.borrow_mut().push(e)));
        list.update(cx, |l, _| l.on_edit(move |e, _, _| l2.borrow_mut().push(e)));
    });
    log
}

fn pick(cx: &mut TestAppContext, h: AnyWindowHandle, trigger: &'static str, item: &'static str) {
    act(cx, h, |w, cx| w.click(trigger, cx));
    act(cx, h, |w, cx| w.click(item, cx));
}

fn utc(y: i16, m: i8, d: i8, hh: i8) -> String {
    date(y, m, d)
        .at(hh, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
        .timestamp()
        .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string()
}

fn patch(id: &str, change: TaskChange) -> TaskEdit {
    TaskEdit::Patch {
        id: id.into(),
        change,
    }
}

use moduo_tasks_core::activity::ActorType;
use moduo_tasks_core::feed::{ActivityEntry, Comment};
use moduo_tasks_ui::feed::FeedData;
use serde_json::json;

fn change(id: &str, minute: i64, field: &str) -> ActivityEntry {
    ActivityEntry {
        id: id.into(),
        op: "tasks.update".into(),
        payload: json!({ "fields": [field] }),
        actor_type: ActorType::User,
        actor_id: Some(if minute % 2 == 0 {
            "u1".into()
        } else {
            "u2".into()
        }),
        actor_label: Some("Ola".into()),
        created_at: format!("2026-10-0{}T10:00:00Z", 1 + minute),
    }
}

fn comment(id: &str, day: i64, author: &str, body: &str) -> Comment {
    Comment {
        id: id.into(),
        body: body.into(),
        author_id: Some(author.into()),
        author_label: Some("Ola".into()),
        created_at: format!("2026-10-0{day}T12:00:00Z"),
        edited_at: None,
        deleted_at: None,
    }
}

fn with_feed(cx: &mut TestAppContext, host: &Entity<Host>, data: FeedData) {
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| {
        d.set_task(Some("t1".into()), cx);
        d.set_feed("t1", data, cx);
    });
}

#[gpui::test]
fn runs_of_changes_fold_between_comments(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    // Four changes by different people on different days, then a comment, then one change.
    let activity = vec![
        change("a1", 0, "title"),
        change("a2", 1, "priority"),
        change("a3", 2, "due_date"),
        change("a4", 3, "title"),
        change("a5", 6, "priority"),
    ];
    let comments = vec![comment("c1", 6, "u2", "Looks good")];
    with_feed(cx, &host, FeedData { activity, comments });
    assert_eq!(
        label(cx, h, "feed-fold").as_deref(),
        Some("Show 4 earlier changes")
    );
    assert_eq!(label(cx, h, "comment-c1").as_deref(), Some("Looks good"));
    assert!(
        label(cx, h, "feed-line-a5").is_some(),
        "the run after the last comment shows"
    );
    act(cx, h, |w, cx| w.click("feed-fold", cx));
    assert!(label(cx, h, "feed-line-a1").is_some(), "the fold opens");
    act(cx, h, |w, cx| w.click("feed-filter-comments", cx));
    assert!(
        label(cx, h, "feed-line-a5").is_none() && label(cx, h, "comment-c1").is_some(),
        "Comments shows the talk only"
    );
}

#[gpui::test]
fn post_edit_delete_my_comment(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    let log = edits(cx, &host);
    with_feed(
        cx,
        &host,
        FeedData {
            activity: vec![],
            comments: vec![
                comment("c1", 2, "u1", "Mine"),
                comment("c2", 3, "u2", "Theirs"),
            ],
        },
    );
    act(cx, h, |w, cx| w.click("feed-composer", cx));
    act(cx, h, |w, cx| w.input("Ship it", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    pick(cx, h, "comment-c1-menu", "comment-c1-edit");
    act(cx, h, |w, cx| w.input(" now", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    pick(cx, h, "comment-c1-menu", "comment-c1-delete");
    assert!(
        label(cx, h, "comment-c2-menu").is_none(),
        "no menu on someone else's comment"
    );
    assert_eq!(
        *log.borrow(),
        vec![
            TaskEdit::PostComment {
                id: "t1".into(),
                body: "Ship it".into()
            },
            TaskEdit::EditComment {
                comment_id: "c1".into(),
                body: "Mine now".into()
            },
            TaskEdit::DeleteComment {
                comment_id: "c1".into()
            },
        ]
    );
}

#[gpui::test]
fn the_thread_rereads_when_the_store_sees_a_comment_of_this_task_change(cx: &mut TestAppContext) {
    let snap = snapshot((0..3).map(task).collect());
    let (_h, host) = mount(cx, snap.clone());
    let asked: Rc<RefCell<Vec<String>>> = Rc::default();
    let a = asked.clone();
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, _| {
        d.on_feed_request(move |id, _, _| a.borrow_mut().push(id))
    });
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    assert_eq!(
        *asked.borrow(),
        vec!["t1".to_string()],
        "opening the task reads its thread"
    );
    let mut next = (*snap).clone();
    next.comment_counts = Arc::new([("t1".to_string(), 1usize)].into_iter().collect());
    detail.update(cx, |d, cx| d.set_snapshot(Arc::new(next.clone()), cx));
    assert_eq!(
        asked.borrow().len(),
        2,
        "a comment of this task changed: read again"
    );
    let mut other = next.clone();
    other.comment_counts = Arc::new(
        [("t1".to_string(), 1usize), ("t2".to_string(), 3usize)]
            .into_iter()
            .collect(),
    );
    detail.update(cx, |d, cx| d.set_snapshot(Arc::new(other), cx));
    assert_eq!(asked.borrow().len(), 2, "another task's comments don't");
}
