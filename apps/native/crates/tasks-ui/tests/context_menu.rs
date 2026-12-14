//! NT-17 contract: the row's context menu (AC8 its part): Rename, Mark done / Mark not done, Delete
//! from `task-context-menu.tsx` :128-220, acting on the pressed row, not the cursor's. Without
//! edit rights the write items are disabled. The brief's case: "the menu acts on the pressed row".

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_core::plan_state::PlanState;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{
    ClearCursor, CursorNext, CursorPrev, DeleteTask, EditTitle, ToggleDone, KEY_CONTEXT,
};
use moduo_tasks_ui::list::{ListIntent, TaskList};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::ClickOptions;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::MouseButton;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, TestAppContext,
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

fn snapshot(tasks: Vec<Task>) -> Snapshot {
    Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1", "Acme rebrand")]),
        ..Snapshot::default()
    }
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

/// The owner of the cursor: the frame's `PlanState`.
struct Host {
    plan: PlanState,
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.list.clone())
    }
}

fn bind(cx: &mut App) {
    let p = format!("{KEY_CONTEXT} && !Input");
    cx.bind_keys([
        KeyBinding::new("down", CursorNext, Some(&p)),
        KeyBinding::new("j", CursorNext, Some(&p)),
        KeyBinding::new("up", CursorPrev, Some(&p)),
        KeyBinding::new("k", CursorPrev, Some(&p)),
        KeyBinding::new("escape", ClearCursor, Some(&p)),
        KeyBinding::new("space", ToggleDone, Some(&p)),
        KeyBinding::new("x", ToggleDone, Some(&p)),
        KeyBinding::new("e", EditTitle, Some(&p)),
        KeyBinding::new("cmd-backspace", DeleteTask, Some(&p)),
        KeyBinding::new("cmd-delete", DeleteTask, Some(&p)),
    ]);
}

fn mount(cx: &mut TestAppContext, n: usize) -> (AnyWindowHandle, Entity<Host>) {
    cx.update(moduo_ui::init);
    cx.update(bind);
    let snap = Arc::new(snapshot((0..n).map(task).collect()));
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap, clock()));
        Host {
            plan: PlanState::open("w", None, None, false),
            list,
        }
    });
    let host = window.root(cx).unwrap();
    let h = host.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| {
                    h.plan.set_cursor(id.clone());
                    h.list.update(cx, |l, cx| l.set_cursor(id, cx));
                });
            })
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

use moduo_contracts::vocab::TaskStatus;
use std::cell::RefCell;
use std::rc::Rc;

fn intents(cx: &mut TestAppContext, host: &Entity<Host>) -> Rc<RefCell<Vec<ListIntent>>> {
    let log: Rc<RefCell<Vec<ListIntent>>> = Rc::default();
    let l = log.clone();
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |list, _| {
            list.on_intent(move |i, _, _| l.borrow_mut().push(i))
        });
    });
    log
}

fn right_click(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) {
    act(cx, h, move |w, cx| {
        w.click_with_options(id, ClickOptions::new().with_button(MouseButton::Right), cx)
    });
}

#[gpui::test]
fn the_menu_acts_on_the_pressed_row(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let log = intents(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));

    right_click(cx, h, "task-t3");
    act(cx, h, |w, cx| w.click("row-done", cx));
    assert_eq!(
        *log.borrow(),
        vec![ListIntent::ToggleDone("t3".into())],
        "the pressed row, not the cursor's"
    );

    right_click(cx, h, "task-t5");
    act(cx, h, |w, cx| w.click("row-delete", cx));
    assert_eq!(log.borrow().last(), Some(&ListIntent::Delete("t5".into())));

    right_click(cx, h, "task-t7");
    act(cx, h, |w, cx| w.click("row-rename", cx));
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert!(
            w.find("task-t7-editor").focused() == Some(true),
            "Rename edits that row's title in place"
        );
    })
    .unwrap();
}

#[gpui::test]
fn a_done_row_offers_mark_not_done(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    cx.update(bind);
    let mut tasks: Vec<Task> = (0..5).map(task).collect();
    tasks[2].status = TaskStatus::Done;
    let snap = Arc::new(snapshot(tasks));
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap, clock()));
        Host {
            plan: PlanState::open("w", None, None, false),
            list,
        }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    let h: AnyWindowHandle = window.into();
    cx.run_until_parked();
    // Display hides completed tasks behind the list's end line (NV-10): show them.
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.click("list-completed", cx);
    })
    .unwrap();
    cx.run_until_parked();
    right_click(cx, h, "task-t2");
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert_eq!(w.find("row-done").label(), Some("Mark not done"));
    })
    .unwrap();
    right_click(cx, h, "task-t1");
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert_eq!(w.find("row-done").label(), Some("Mark done"));
    })
    .unwrap();
}

#[gpui::test]
fn without_edit_rights_the_write_items_do_nothing(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, 20);
    let log = intents(cx, &host);
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, cx| l.set_can_edit(false, cx));
    });
    for item in ["row-done", "row-delete", "row-rename"] {
        right_click(cx, h, "task-t2");
        act(cx, h, |w, cx| w.click(item, cx));
    }
    assert!(log.borrow().is_empty());
}

#[gpui::test]
fn a_wont_do_row_offers_reopen(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    cx.update(bind);
    let mut tasks: Vec<Task> = (0..3).map(task).collect();
    tasks[1].status = TaskStatus::Archived;
    let snap = Arc::new(snapshot(tasks));
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap, clock()));
        Host {
            plan: PlanState::open("w", None, None, false),
            list,
        }
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    let h: AnyWindowHandle = window.into();
    cx.run_until_parked();
    // Won't do sits in its own place; the selected one stays in view (NV-10).
    window
        .update(cx, |host, _, cx| {
            host.list
                .update(cx, |l, cx| l.set_cursor(Some("t1".into()), cx))
        })
        .unwrap();
    cx.run_until_parked();
    right_click(cx, h, "task-t1");
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        assert_eq!(w.find("row-done").label(), Some("Reopen"));
    })
    .unwrap();
}
