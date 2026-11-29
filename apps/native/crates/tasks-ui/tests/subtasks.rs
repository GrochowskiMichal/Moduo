//! NT-24 contract (AC10 its part, AC8 its part): subtasks show under their parent in the list and
//! the pane; they are added, checked off and reordered in the pane (⌥⇧↑/↓, here its menu's Move up);
//! `>` nests under the row above and `<` un-nests. React: `task-detail-collections.tsx`
//! `SubtasksSection` :61, `SubtaskRow` :186; `list-keys.ts` :122-125.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::{
    CursorNext, ExpandRow, Nest, OpenDue, OpenSchedule, Unnest, KEY_CONTEXT,
};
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
            KeyBinding::new("shift-.", Nest, Some(&p)),
            KeyBinding::new("shift-,", Unnest, Some(&p)),
            KeyBinding::new("right", ExpandRow, Some(&p)),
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

use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::statuses::StatusTarget;

fn child(id: &str, parent: &str, pos: &str, done: bool) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        parent_id: Some(parent.into()),
        title: format!("Sub {id}"),
        position: pos.into(),
        status: if done {
            TaskStatus::Done
        } else {
            TaskStatus::Todo
        },
        ..Task::default()
    }
}

fn family() -> Arc<Snapshot> {
    let mut v: Vec<Task> = (0..3).map(task).collect();
    v.push(child("s1", "t1", "0000000001a", true));
    v.push(child("s2", "t1", "0000000001b", false));
    snapshot(v)
}

#[gpui::test]
fn add_check_reorder_in_the_pane(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, family());
    let log = edits(cx, &host);
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    act(cx, h, |w, cx| w.click("detail-subtask-field", cx));
    act(cx, h, |w, cx| w.input("Write copy", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    act(cx, h, |w, cx| w.click("subtask-s2-check", cx));
    pick(cx, h, "subtask-s2", "subtask-s2-up");
    let log = log.borrow();
    assert_eq!(
        log[0],
        TaskEdit::AddSubtask {
            parent: "t1".into(),
            title: "Write copy".into()
        }
    );
    assert_eq!(
        log[1],
        TaskEdit::Status {
            id: "s2".into(),
            target: StatusTarget::Category(TaskStatusCategory::Done)
        }
    );
    match &log[2] {
        TaskEdit::Patch { id, change } => {
            assert_eq!(id, "s2");
            let p = change.position.clone().expect("a new position");
            assert!(p.as_str() < "0000000001a", "s2 moves before s1: {p}");
        }
        other => panic!("expected a reorder, got {other:?}"),
    }
}

#[gpui::test]
fn greater_than_nests_and_less_than_unnests(cx: &mut TestAppContext) {
    let mut v: Vec<Task> = (0..3).map(task).collect();
    v.push(child("s1", "t0", "0000000000a", false));
    let (h, host) = mount(cx, snapshot(v));
    let log = edits(cx, &host);
    act(cx, h, |w, cx| w.click("task-t2", cx));
    act(cx, h, |w, cx| w.press("shift-.", cx));
    act(cx, h, |w, cx| w.click("task-t0", cx));
    act(cx, h, |w, cx| w.press("right", cx));
    act(cx, h, |w, cx| w.press("j", cx));
    act(cx, h, |w, cx| w.press("shift-,", cx));
    assert_eq!(
        *log.borrow(),
        vec![
            TaskEdit::SetParent {
                id: "t2".into(),
                parent: Some("t1".into())
            },
            TaskEdit::SetParent {
                id: "s1".into(),
                parent: None
            },
        ]
    );
}

#[gpui::test]
fn a_parent_shows_its_count_and_progress(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, family());
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    assert_eq!(
        label(cx, h, "detail-subtasks").as_deref(),
        Some("Subtasks 1/2")
    );
    assert_eq!(
        label(cx, h, "task-t1-subtasks").as_deref(),
        Some("1 of 2 subtasks done")
    );
}

#[gpui::test]
fn deleting_a_parent_promotes_its_subtasks(cx: &mut TestAppContext) {
    // The parent is gone from the copy (deleted): its subtasks list at the top level, never hidden.
    let mut v: Vec<Task> = (0..2).map(task).collect();
    v.push(child("s1", "gone", "0000000001a", false));
    let (h, _) = mount(cx, snapshot(v));
    assert!(
        label(cx, h, "task-s1").is_some()
            || cx
                .update_window(h, |_, w, cx| {
                    w.render_frame(cx);
                    w.try_find("task-s1").is_some()
                })
                .unwrap()
    );
}
