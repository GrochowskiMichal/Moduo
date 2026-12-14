//! NT-37 contract (AC15 its part): in the Inbox, 1 files the cursor's task into a project, 2
//! declines it (someone else's goes back with a note), 3 marks it a duplicate of another task, and
//! H snoozes it; each reports one triage (the owner's command offers the Undo), and the cursor moves
//! on to the next item. React: `inbox-view.tsx`, `inbox-triage.ts`.
//!
//! The trap: the keys work only in the Inbox.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{
    TriageAccept, TriageDecline, TriageDuplicate, TriageSnooze, KEY_CONTEXT,
};
use moduo_tasks_ui::list::{InboxIntent, TaskList};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, TestAppContext,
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

fn task(id: &str, creator: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "inbox".into(),
        title: format!("Task {id}"),
        position: id.into(),
        creator_id: creator.into(),
        assignee_id: Some("u1".into()),
        ..Task::default()
    }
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
    list: Entity<TaskList>,
    cursor: Option<String>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(700.)).child(self.list.clone())
    }
}

type Seen = Rc<RefCell<Vec<InboxIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<Host>, Seen) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("1", TriageAccept, Some(&p)),
            KeyBinding::new("2", TriageDecline, Some(&p)),
            KeyBinding::new("3", TriageDuplicate, Some(&p)),
            KeyBinding::new("h", TriageSnooze, Some(&p)),
        ]);
    });
    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![
            task("t0", "u1"),
            task("t1", "mike"),
            task("t2", "u1"),
            task("t3", "u1"),
        ]),
        buckets: Arc::new(vec![
            bucket("inbox", "Inbox", true),
            bucket("b2", "Website", false),
        ]),
        ..Snapshot::default()
    });
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap, clock());
            l.set_place("inbox", cx);
            l
        });
        Host { list, cursor: None }
    });
    let host = window.root(cx).unwrap();
    let seen: Seen = Rc::default();
    let (s, h) = (seen.clone(), host.clone());
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_inbox(move |i, _, _| s.borrow_mut().push(i));
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| {
                    h.cursor = id.clone();
                    h.list.update(cx, |l, cx| l.set_cursor(id, cx));
                });
            });
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn last(seen: &Seen) -> InboxIntent {
    seen.borrow().last().cloned().expect("a triage")
}

#[gpui::test]
fn file_decline_duplicate_and_snooze_each_act_and_offer_undo(cx: &mut TestAppContext) {
    let (h, _host, seen) = mount(cx);
    // 1: file into a project.
    act(cx, h, |w, cx| w.click("task-t0", cx));
    act(cx, h, |w, cx| w.press("1", cx));
    act(cx, h, |w, cx| w.click("inbox-file-b2", cx));
    assert_eq!(
        last(&seen),
        InboxIntent::Accept {
            id: "t0".into(),
            project_id: "b2".into()
        }
    );

    // 2 on someone else's: a note, and back it goes.
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("2", cx));
    act(cx, h, |w, cx| w.input("not mine", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        last(&seen),
        InboxIntent::Decline {
            id: "t1".into(),
            note: "not mine".into(),
            hand_back: true
        }
    );

    // 2 on your own: Won't do at once.
    act(cx, h, |w, cx| w.click("task-t2", cx));
    act(cx, h, |w, cx| w.press("2", cx));
    assert_eq!(
        last(&seen),
        InboxIntent::Decline {
            id: "t2".into(),
            note: String::new(),
            hand_back: false
        }
    );

    // 3: a duplicate of another task.
    act(cx, h, |w, cx| w.click("task-t3", cx));
    act(cx, h, |w, cx| w.press("3", cx));
    act(cx, h, |w, cx| w.click("inbox-dup-t0", cx));
    assert_eq!(
        last(&seen),
        InboxIntent::Duplicate {
            id: "t3".into(),
            original_id: "t0".into()
        }
    );

    // H: snooze until tomorrow.
    act(cx, h, |w, cx| w.click("task-t2", cx));
    act(cx, h, |w, cx| w.press("h", cx));
    act(cx, h, |w, cx| w.click("inbox-snooze-tomorrow", cx));
    assert_eq!(
        last(&seen),
        InboxIntent::Snooze {
            id: "t2".into(),
            until: "2026-10-15".into()
        }
    );
}

#[gpui::test]
fn the_cursor_moves_to_the_next_item(cx: &mut TestAppContext) {
    let (h, host, _seen) = mount(cx);
    act(cx, h, |w, cx| w.click("task-t2", cx));
    act(cx, h, |w, cx| w.press("2", cx));
    let cursor = host.read_with(cx, |h, _| h.cursor.clone());
    assert_eq!(
        cursor.as_deref(),
        Some("t3"),
        "the next item takes the cursor"
    );
}
