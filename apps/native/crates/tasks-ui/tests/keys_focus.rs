//! NT-40 contract (AC8 its part): the Focus keys, one case each (⏎ Done, Esc declines an offer,
//! C captures, S skips, W hands off, ⇧F makes an Up next row the Now card), and q on a List row
//! toggles the queue. React: `focus-view.tsx` :528, `lib/hotkeys/registry.ts` :130-135,
//! `queue-toggle.tsx`.
//!
//! The trap: the keys are the screen's only while it holds focus (⏎ has no Undo).

#![allow(dead_code, unused_imports)]

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task, TaskQueueEntry};
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::focus_view::{FocusIntent, FocusView, FOCUS_CONTEXT};
use moduo_tasks_ui::keys::*;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, TestAppContext,
    Window,
};

fn bucket() -> Bucket {
    Bucket {
        id: "b1".into(),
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

fn task(id: &str) -> Task {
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

fn snap(tasks: Vec<Task>, queue: Vec<TaskQueueEntry>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket()]),
        queue: Arc::new(queue),
        ..Snapshot::default()
    })
}

fn three() -> Arc<Snapshot> {
    snap(
        vec![task("t0"), task("t1"), task("t2")],
        vec![entry("t0", "a"), entry("t1", "b"), entry("t2", "c")],
    )
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 14)
            .at(10, 0, 0, 0)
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

type Seen = Rc<RefCell<Vec<FocusIntent>>>;

fn mount(cx: &mut TestAppContext, s: Arc<Snapshot>) -> (AnyWindowHandle, Entity<FocusView>, Seen) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| {
        let p = format!("{FOCUS_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("enter", FocusEnter, Some(&p)),
            KeyBinding::new("escape", FocusDecline, Some(&p)),
            KeyBinding::new("c", FocusCapture, Some(&p)),
            KeyBinding::new("s", FocusSkip, Some(&p)),
            KeyBinding::new("w", FocusHandOff, Some(&p)),
            KeyBinding::new("shift-f", FocusPromote, Some(&p)),
        ]);
    });
    let window = cx.add_window(move |_, cx| Host {
        view: cx.new(|_| FocusView::new(s, clock())),
    });
    let host = window.root(cx).unwrap();
    let view = cx.update(|cx| host.read(cx).view.clone());
    let seen: Seen = Rc::default();
    let sn = seen.clone();
    view.update(cx, |v, _| {
        v.on_intent(move |i, _, _| sn.borrow_mut().push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), view, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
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

/// The screen takes focus (as it does when the place opens).
fn focus_screen(cx: &mut TestAppContext, h: AnyWindowHandle) {
    act(cx, h, |w, cx| w.click("focus-screen", cx));
}

fn last(seen: &Seen) -> Option<FocusIntent> {
    seen.borrow().last().cloned()
}

#[gpui::test]
fn enter_finishes_the_now_card(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, three());
    focus_screen(cx, h);
    press(cx, h, "enter");
    assert_eq!(last(&seen), Some(FocusIntent::Done { id: "t0".into() }));
}

#[gpui::test]
fn escape_with_no_offer_does_nothing(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, three());
    focus_screen(cx, h);
    press(cx, h, "escape");
    assert!(seen.borrow().is_empty());
}

#[gpui::test]
fn c_captures(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, three());
    focus_screen(cx, h);
    press(cx, h, "c");
    assert_eq!(last(&seen), Some(FocusIntent::Capture));
}

#[gpui::test]
fn s_skips(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, three());
    focus_screen(cx, h);
    press(cx, h, "s");
    assert_eq!(last(&seen), Some(FocusIntent::Skip { id: "t0".into() }));
}

#[gpui::test]
fn w_hands_off(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, three());
    focus_screen(cx, h);
    press(cx, h, "w");
    assert_eq!(last(&seen), Some(FocusIntent::HandOff { id: "t0".into() }));
}

#[gpui::test]
fn shift_f_makes_an_up_next_row_the_now_card(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, three());
    act(cx, h, |w, cx| w.click("focus-next-t2", cx));
    press(cx, h, "shift-f");
    assert_eq!(last(&seen), Some(FocusIntent::Promote { id: "t2".into() }));
}

#[gpui::test]
fn q_on_a_list_row_toggles_the_queue(cx: &mut TestAppContext) {
    use moduo_tasks_ui::list::TaskList;
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([KeyBinding::new("q", ToggleQueue, Some(&p))]);
    });
    struct ListHost {
        list: Entity<TaskList>,
    }
    impl Render for ListHost {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().w(px(900.)).h(px(600.)).child(self.list.clone())
        }
    }
    let s = three();
    let window = cx.add_window(move |_, cx| ListHost {
        list: cx.new(|cx| {
            let mut l = TaskList::new(s, clock());
            l.set_place("b1", cx);
            l
        }),
    });
    let host = window.root(cx).unwrap();
    let list = cx.update(|cx| host.read(cx).list.clone());
    let seen: Rc<RefCell<Vec<String>>> = Rc::default();
    let (sn, l2) = (seen.clone(), list.clone());
    list.update(cx, |l, _| {
        l.on_toggle_queue(move |id, _, _| sn.borrow_mut().push(id));
        l.on_cursor(move |id, _, cx| {
            l2.update(cx, |l, cx| l.set_cursor(id, cx));
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    act(cx, h, |w, cx| w.click("task-t1", cx));
    press(cx, h, "q");
    assert_eq!(seen.borrow().last().cloned(), Some("t1".to_string()));
}
