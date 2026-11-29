//! NT-23 contract (AC10 its part): a task's work sessions and reminders are added, changed and
//! removed from the pane. React: `task-detail-pickers.tsx` `SessionsValue` :164, `ReminderValue` :487;
//! `commands/activity.ts` (sessions, reminders, restore).
//!
//! The brief's third case reads "removing the due date offers to restore its reminders"; in React
//! the offer is for reminders paused by Backlog or Won't do (TV-D12), once the task is open again:
//! that is what this case checks.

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

use moduo_contracts::model::{TaskReminder, TaskSession};
use moduo_contracts::vocab::TaskReminderKind;

fn session(id: &str, task: &str) -> TaskSession {
    TaskSession {
        id: id.into(),
        workspace_id: "w".into(),
        task_id: task.into(),
        user_id: Some("u1".into()),
        starts_at: utc(2026, 10, 9, 15),
        ends_at: utc(2026, 10, 9, 16),
        updated_at: String::new(),
    }
}

fn reminder(id: &str, task: &str, kind: TaskReminderKind, paused: bool) -> TaskReminder {
    TaskReminder {
        id: id.into(),
        workspace_id: "w".into(),
        task_id: task.into(),
        user_id: "u1".into(),
        kind,
        at: None,
        fired_at: None,
        suspended_at: paused.then(|| utc(2026, 10, 8, 0)),
        updated_at: String::new(),
    }
}

fn with(sessions: Vec<TaskSession>, reminders: Vec<TaskReminder>) -> Arc<Snapshot> {
    let mut s = (*snapshot((0..3).map(task).collect())).clone();
    s.sessions = Arc::new(sessions);
    s.reminders = Arc::new(reminders);
    Arc::new(s)
}

fn open(cx: &mut TestAppContext, host: &Entity<Host>, id: &str) {
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    let id = id.to_string();
    detail.update(cx, |d, cx| d.set_task(Some(id), cx));
}

#[gpui::test]
fn add_change_and_remove_a_session(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, with(vec![session("s1", "t1")], vec![]));
    let log = edits(cx, &host);
    open(cx, &host, "t1");
    pick(cx, h, "add-session", "session-add-tomorrow");
    pick(cx, h, "session-s1", "session-s1-tomorrow");
    pick(cx, h, "session-s1", "session-s1-remove");
    assert_eq!(
        *log.borrow(),
        vec![
            TaskEdit::AddSession {
                id: "t1".into(),
                starts_at: utc(2026, 10, 10, 9),
                ends_at: utc(2026, 10, 10, 10)
            },
            TaskEdit::UpdateSession {
                session_id: "s1".into(),
                starts_at: utc(2026, 10, 10, 15),
                ends_at: utc(2026, 10, 10, 16)
            },
            TaskEdit::RemoveSession {
                session_id: "s1".into()
            },
        ]
    );
}

#[gpui::test]
fn add_and_remove_a_reminder(cx: &mut TestAppContext) {
    let (h, host) = mount(
        cx,
        with(
            vec![],
            vec![reminder("r1", "t1", TaskReminderKind::HourBefore, false)],
        ),
    );
    let log = edits(cx, &host);
    open(cx, &host, "t1");
    pick(cx, h, "detail-reminder", "reminder-day_before");
    pick(cx, h, "detail-reminder", "reminder-r1-remove");
    assert_eq!(
        *log.borrow(),
        vec![
            TaskEdit::AddReminder {
                id: "t1".into(),
                kind: TaskReminderKind::DayBefore,
                at: None
            },
            TaskEdit::RemoveReminder {
                reminder_id: "r1".into()
            },
        ]
    );
}

#[gpui::test]
fn removing_the_due_date_offers_to_restore_its_reminders(cx: &mut TestAppContext) {
    let (h, host) = mount(
        cx,
        with(
            vec![],
            vec![reminder("r2", "t1", TaskReminderKind::DayBefore, true)],
        ),
    );
    let log = edits(cx, &host);
    open(cx, &host, "t1");
    pick(cx, h, "detail-reminder", "reminder-restore");
    assert_eq!(
        *log.borrow(),
        vec![TaskEdit::RestoreReminders { id: "t1".into() }]
    );
}

// ---- NT-23 review: a first reminder from the Add property line; before-due needs a due date.

#[gpui::test]
fn a_first_reminder_is_added_from_the_add_property_line(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, with(vec![], vec![]));
    let log = edits(cx, &host);
    open(cx, &host, "t1");
    pick(cx, h, "add-reminder", "reminder-at-tomorrow");
    assert_eq!(
        *log.borrow(),
        vec![TaskEdit::AddReminder {
            id: "t1".into(),
            kind: TaskReminderKind::At,
            at: Some(utc(2026, 10, 10, 9))
        }]
    );
}
