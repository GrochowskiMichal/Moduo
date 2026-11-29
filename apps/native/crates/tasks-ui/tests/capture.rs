//! NT-27 contract (AC11 its part): c from the List and ⌘N from anywhere in Tasks open the capture
//! for the place being looked at; "Add to Focus" captures into my queue; Enter adds and keeps the
//! field for the next one; Esc closes and keeps the draft. React: `capture/task-capture.tsx`.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::{Capture, CursorNext, NewTask, OpenDue, OpenSchedule, KEY_CONTEXT};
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
            KeyBinding::new("c", Capture, Some(&p)),
            KeyBinding::new("cmd-n", NewTask, Some(KEY_CONTEXT)),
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

use std::cell::RefCell;
use std::rc::Rc;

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

fn in_project(cx: &mut TestAppContext, host: &Entity<Host>) {
    let list = host.read_with(cx, |h, _| h.list.clone());
    list.update(cx, |l, cx| l.set_place("b1", cx));
}

fn field_value(cx: &mut TestAppContext, h: AnyWindowHandle) -> Option<String> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find("capture-field").map(|_| ())
    })
    .unwrap()
    .map(|_| String::new())
}

#[gpui::test]
fn c_cmd_n_and_add_to_queue_create_the_task_in_the_right_place(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    let log = edits(cx, &host);
    in_project(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("c", cx));
    act(cx, h, |w, cx| w.input("Call Ana", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    act(cx, h, |w, cx| w.press("escape", cx));
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("cmd-n", cx));
    act(cx, h, |w, cx| w.click("capture-queue", cx));
    act(cx, h, |w, cx| w.click("capture-field", cx));
    act(cx, h, |w, cx| w.input("Next up", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        *log.borrow(),
        vec![
            TaskEdit::Create {
                title: "Call Ana".into(),
                place: "b1".into(),
                queue: false
            },
            TaskEdit::Create {
                title: "Next up".into(),
                place: "b1".into(),
                queue: true
            },
        ]
    );
}

#[gpui::test]
fn enter_adds_and_stays_esc_closes_and_keeps_the_draft(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    let log = edits(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("c", cx));
    act(cx, h, |w, cx| w.input("One", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert!(
        field_value(cx, h).is_some(),
        "the field stays for the next one"
    );
    act(cx, h, |w, cx| w.input("Two", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(log.borrow().len(), 2);
    act(cx, h, |w, cx| w.input("draft", cx));
    act(cx, h, |w, cx| w.press("escape", cx));
    assert!(field_value(cx, h).is_none(), "Esc closes");
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("c", cx));
    let draft = host.read_with(cx, |h, cx| h.list.read(cx).capture_draft(cx));
    assert_eq!(draft.as_deref(), Some("draft"), "and keeps the draft");
}

// ---- NT-28: the recognised parts show as pills; a pasted list offers one task per line.

#[gpui::test]
fn a_pill_removes_its_part_from_the_result_and_leaves_the_words(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    let log = edits(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("c", cx));
    act(cx, h, |w, cx| w.input("Call Ana tomorrow", cx));
    let pill = cx
        .update_window(h, |_, w, cx| {
            w.render_frame(cx);
            w.try_find("capture-pill-0")
                .and_then(|n| n.label().map(String::from))
        })
        .unwrap();
    assert_eq!(
        pill.as_deref(),
        Some("tomorrow"),
        "the date shows as a pill"
    );
    act(cx, h, |w, cx| w.click("capture-pill-0-remove", cx));
    let draft = host.read_with(cx, |h, cx| h.list.read(cx).capture_draft(cx));
    assert_eq!(
        draft.as_deref(),
        Some("Call Ana"),
        "removing it leaves the words"
    );
    act(cx, h, |w, cx| w.click("capture-field", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        *log.borrow(),
        vec![TaskEdit::Create {
            title: "Call Ana".into(),
            place: "all".into(),
            queue: false
        }]
    );
}

#[gpui::test]
fn a_pasted_list_offers_one_task_per_line(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    let log = edits(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("c", cx));
    let list = host.read_with(cx, |h, _| h.list.clone());
    cx.update_window(h, |_, w, cx| {
        list.update(cx, |l, cx| {
            l.paste_into_capture("- Buy milk\n- Call Ana\n- Book flights", w, cx)
        })
    })
    .unwrap();
    let offer = cx
        .update_window(h, |_, w, cx| {
            w.render_frame(cx);
            w.try_find("capture-paste")
                .and_then(|n| n.label().map(String::from))
        })
        .unwrap();
    assert_eq!(offer.as_deref(), Some("Add 3 tasks"));
    act(cx, h, |w, cx| w.click("capture-paste", cx));
    let titles: Vec<String> = log
        .borrow()
        .iter()
        .filter_map(|e| match e {
            TaskEdit::Create { title, .. } => Some(title.clone()),
            _ => None,
        })
        .collect();
    assert_eq!(titles, ["Buy milk", "Call Ana", "Book flights"]);
}
