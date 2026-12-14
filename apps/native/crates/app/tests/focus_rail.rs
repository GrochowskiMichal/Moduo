//! NT-57 (AC15, AC8, AC14 their parts): in Focus, C opens a capture that files into my queue and W
//! opens the hand-off (waiting on, check back, where I left off), after which the moment between
//! two tasks takes Now's place; ⇧F on a List row puts the task on the Now card; the rail's Delete
//! project… asks first and Archive… asks Won't do · Move · Keep when the project has open work.
//!
//! The traps: C and W are the Focus screen's keys (the List has its own c); Cancel on a confirm
//! writes nothing; a project with nothing open is archived without asking.

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use moduo_app::hotkeys;
use moduo_app::tasks_frame::{CenterPane, RailPane, TasksFrame};
use moduo_app::tasks_ops::StructureCmd;
use moduo_app::tasks_project::{watch_sent, Sent};
use moduo_contracts::model::{Bucket, Task, TaskQueueEntry, TaskWaitingEntry};
use moduo_contracts::vocab::{TaskStatus, TaskWaitingKind};
use moduo_tasks_commands::CloseChoice;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::focus_hand_off::HandOff;
use moduo_tasks_ui::focus_view::FocusIntent;
use moduo_tasks_ui::rail_view::RailIntent;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use moduo_ui::Root;

// ── Fixtures ─────────────────────────────────────────────────────────────────

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt57-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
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
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn task(id: &str, project: &str, title: &str, position: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: project.into(),
        title: title.into(),
        position: position.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        ..Task::default()
    }
}

fn queued(task_id: &str, position: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("q-{task_id}"),
        workspace_id: "w1".into(),
        user_id: "u1".into(),
        task_id: task_id.into(),
        position: position.into(),
        queued_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
    }
}

/// Website holds Now (t0), a task not lined up (t2) and a quick one (t3, 10 minutes); Launch holds
/// the next in line (t1); Empty has nothing in it.
fn snap_with(queue: Vec<TaskQueueEntry>, waiting: Vec<TaskWaitingEntry>) -> Arc<Snapshot> {
    let mut quick = task("t3", "p1", "Send invoice", "d");
    quick.estimate_minutes = Some(Some(10));
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![
            task("t0", "p1", "Write the brief", "a"),
            task("t1", "p2", "Book the venue", "b"),
            task("t2", "p1", "Pick a font", "c"),
            quick,
        ]),
        buckets: Arc::new(vec![
            bucket("inbox-1", "Inbox", true),
            bucket("p1", "Website", false),
            bucket("p2", "Launch", false),
            bucket("p3", "Empty", false),
        ]),
        queue: Arc::new(queue),
        waiting: Arc::new(waiting),
        ..Snapshot::default()
    })
}

fn snap() -> Arc<Snapshot> {
    snap_with(vec![queued("t0", "a"), queued("t1", "b")], vec![])
}

// ── The app's rail and centre in a window, every write watched ───────────────

struct Host {
    frame: Entity<TasksFrame>,
    rail: Entity<RailPane>,
    center: Entity<CenterPane>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .w(px(1300.))
            .h(px(900.))
            .flex()
            .child(div().w(px(300.)).h_full().child(self.rail.clone()))
            .child(div().w(px(1000.)).h_full().child(self.center.clone()))
    }
}

type Seen = Rc<RefCell<Vec<Sent>>>;

fn mount(cx: &mut TestAppContext, name: &str) -> (AnyWindowHandle, Entity<TasksFrame>, Seen) {
    cx.update(moduo_ui::init);
    cx.update(hotkeys::init);
    let seen: Seen = Rc::default();
    let k = seen.clone();
    cx.update(|cx| watch_sent(cx, move |s| k.borrow_mut().push(s.clone())));
    let dir = folder(name);
    let slot: Rc<RefCell<Option<Entity<Host>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        let (f1, f2) = (frame.clone(), frame.clone());
        let host = cx.new(|cx| Host {
            frame,
            rail: cx.new(|cx| RailPane::new(f1, cx)),
            center: cx.new(|cx| CenterPane::new(f2, cx)),
        });
        *s.borrow_mut() = Some(host.clone());
        Root::new(host, window, cx)
    });
    let host = slot.borrow().clone().unwrap();
    let frame = cx.update(|cx| host.read(cx).frame.clone());
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, _| w.activate_window()).unwrap();
    frame.update(cx, |f, cx| {
        f.set_snapshot(snap(), cx);
        f.pick("all", cx);
    });
    cx.run_until_parked();
    (h, frame, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn click(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) {
    let id = gpui::SharedString::from(id.to_string());
    act(cx, h, move |w, cx| w.click(id, cx));
}

fn press(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.press(key, cx));
}

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some_and(|s| s.visible())
    })
    .unwrap()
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

fn pick(cx: &mut TestAppContext, h: AnyWindowHandle, frame: &Entity<TasksFrame>, place: &str) {
    frame.update(cx, |f, cx| f.pick(place, cx));
    act(cx, h, |_, _| {});
}

/// Focus is open and holds the keyboard (as it does when the place opens).
fn on_focus(cx: &mut TestAppContext, h: AnyWindowHandle, frame: &Entity<TasksFrame>) {
    pick(cx, h, frame, "today");
    click(cx, h, "focus-screen");
}

fn last(seen: &Seen) -> Sent {
    seen.borrow()
        .last()
        .cloned()
        .expect("a write reached the app")
}

fn project_menu(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str, item: &str) {
    let row = gpui::SharedString::from(format!("rail-{id}"));
    act(cx, h, move |w, cx| w.right_click(row, cx));
    click(cx, h, &format!("rail-{id}-{item}"));
}

// ── Focus ────────────────────────────────────────────────────────────────────

#[gpui::test]
fn c_in_focus_opens_capture_into_the_queue(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "capture");
    on_focus(cx, h, &frame);
    press(cx, h, "c");
    assert!(shown(cx, h, "focus-capture"), "C opens the capture");
    assert!(seen.borrow().is_empty(), "nothing is written on opening");
    act(cx, h, |w, cx| w.input("Call Ola", cx));
    press(cx, h, "enter");
    assert_eq!(
        last(&seen),
        Sent::Edit(TaskEdit::Create {
            title: "Call Ola".into(),
            place: "today".into(),
            queue: true,
        }),
        "a capture from Focus goes into my queue"
    );
    assert!(
        shown(cx, h, "focus-capture"),
        "the field stays for the next one"
    );
    press(cx, h, "escape");
    assert!(!shown(cx, h, "focus-capture"), "Esc closes it");
}

#[gpui::test]
fn w_hands_off_and_shows_the_between_state(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "hand-off");
    on_focus(cx, h, &frame);
    assert_eq!(
        label(cx, h, "focus-now").as_deref(),
        Some("Write the brief")
    );
    press(cx, h, "w");
    assert!(shown(cx, h, "focus-hand-off"), "W opens the hand-off");

    // Pick who or what: typed, it's offered as something else.
    act(cx, h, |w, cx| w.input("Ola's review", cx));
    click(cx, h, "hand-off-typed");
    assert_eq!(
        label(cx, h, "hand-off-target").as_deref(),
        Some("Waiting on Ola's review")
    );
    click(cx, h, "hand-off-check-back-2h");
    click(cx, h, "hand-off-submit");
    let Sent::Structure(StructureCmd::HandOff { id, hand_off }) = last(&seen) else {
        panic!("Hand off writes the hand-off, got {:?}", last(&seen))
    };
    assert_eq!(id, "t0");
    let HandOff {
        target,
        check_back_at,
        note,
    } = hand_off;
    assert_eq!(target, "Ola's review");
    assert!(check_back_at.is_some(), "the check-back goes with it");
    assert_eq!(note, "");
    assert!(!shown(cx, h, "focus-hand-off"), "the hand-off closes");

    // Between two tasks: leaving Website for Launch offers its quick task in Now's place.
    assert!(shown(cx, h, "focus-offer"), "the between state shows");
    assert_eq!(
        label(cx, h, "focus-offer-task").as_deref(),
        Some("Send invoice")
    );
    assert!(!shown(cx, h, "focus-now"), "the offer holds Now's place");

    // The store answers (t0 waits now, In flight); Not now answers the offer.
    let waits = TaskWaitingEntry {
        id: "wait-1".into(),
        workspace_id: "w1".into(),
        task_id: "t0".into(),
        kind: TaskWaitingKind::Text,
        reference: None,
        label: Some("Ola's review".into()),
        since: "2026-10-01T00:00:00Z".into(),
        created_by: Some("u1".into()),
        updated_at: "2026-10-01T00:00:00Z".into(),
    };
    frame.update(cx, |f, cx| {
        f.set_snapshot(
            snap_with(vec![queued("t0", "a"), queued("t1", "b")], vec![waits]),
            cx,
        )
    });
    act(cx, h, |_, _| {});
    press(cx, h, "escape");
    assert!(!shown(cx, h, "focus-offer"), "Not now answers it");
    assert_eq!(
        label(cx, h, "focus-now").as_deref(),
        Some("Book the venue"),
        "the next task is Now; the handed-off one is in flight"
    );
}

#[gpui::test]
fn shift_f_on_a_row_makes_it_the_now_card(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "focus-on");
    pick(cx, h, &frame, "p1");
    frame.update(cx, |f, cx| f.select(Some("t2".into()), cx));
    let list = cx.update(|cx| frame.read(cx).list().clone());
    act(cx, h, move |w, cx| {
        list.update(cx, |l, cx| l.focus_handle(cx).focus(w, cx))
    });
    press(cx, h, "shift-f");
    assert_eq!(
        last(&seen),
        Sent::Structure(StructureCmd::Focus(FocusIntent::Promote {
            id: "t2".into()
        })),
        "⇧F is Focus on this"
    );

    // The queue's answer puts it on top: Focus shows it on the Now card.
    frame.update(cx, |f, cx| {
        f.set_snapshot(
            snap_with(
                vec![queued("t2", "0"), queued("t0", "a"), queued("t1", "b")],
                vec![],
            ),
            cx,
        )
    });
    pick(cx, h, &frame, "today");
    assert_eq!(label(cx, h, "focus-now").as_deref(), Some("Pick a font"));
}

// ── The rail ─────────────────────────────────────────────────────────────────

#[gpui::test]
fn delete_project_asks_first_cancel_writes_nothing(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, "delete");
    project_menu(cx, h, "p1", "delete");
    assert!(shown(cx, h, "project-delete"), "Delete project… asks first");
    assert!(
        seen.borrow().is_empty(),
        "nothing deleted before the answer"
    );
    click(cx, h, "project-delete-cancel");
    assert!(!shown(cx, h, "project-delete"));
    assert!(seen.borrow().is_empty(), "Cancel writes nothing");

    project_menu(cx, h, "p1", "delete");
    click(cx, h, "project-delete-action");
    assert_eq!(
        last(&seen),
        Sent::Rail(RailIntent::DeleteProject { id: "p1".into() })
    );
    assert_eq!(seen.borrow().len(), 1, "one delete");
}

#[gpui::test]
fn archive_with_open_tasks_offers_keep_and_move(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, "archive");
    project_menu(cx, h, "p1", "archive");
    assert!(shown(cx, h, "project-archive"), "open work: Archive… asks");
    assert_eq!(
        label(cx, h, "project-archive-count").as_deref(),
        Some("3 open tasks — Won’t do · Move · Keep")
    );
    for id in [
        "project-archive-wont-do",
        "project-archive-move",
        "project-archive-keep",
    ] {
        assert!(shown(cx, h, id), "{id} is offered");
    }
    assert!(
        seen.borrow().is_empty(),
        "nothing archived before the answer"
    );

    // Move… picks where the open tasks go, then moves and archives.
    click(cx, h, "project-archive-move");
    assert!(shown(cx, h, "project-archive-to-p2"), "the other projects");
    assert!(
        !shown(cx, h, "project-archive-to-p1"),
        "never the project itself"
    );
    click(cx, h, "project-archive-to-p2");
    click(cx, h, "project-archive-move-confirm");
    assert_eq!(
        last(&seen),
        Sent::Structure(StructureCmd::Archive {
            id: "p1".into(),
            choice: CloseChoice::Move("p2".into()),
        })
    );
    assert!(!shown(cx, h, "project-archive"), "the dialog closes");

    // Keep leaves them where they are.
    project_menu(cx, h, "p1", "archive");
    click(cx, h, "project-archive-keep");
    assert_eq!(
        last(&seen),
        Sent::Structure(StructureCmd::Archive {
            id: "p1".into(),
            choice: CloseChoice::Keep,
        })
    );

    // Nothing open: archived without asking.
    project_menu(cx, h, "p3", "archive");
    assert!(!shown(cx, h, "project-archive"));
    assert_eq!(
        last(&seen),
        Sent::Structure(StructureCmd::Archive {
            id: "p3".into(),
            choice: CloseChoice::Keep,
        })
    );
}
