//! NT-22 contract (AC10, AC8 its part): due day and time, the scheduled time and the estimate
//! edit and save; clearing a date saves "nothing set", never today; a late row's Move offers Today
//! and Tomorrow; s and d open on the cursor row. React: `task-detail-pickers.tsx` (`DueTimeValue`,
//! `EstimateValue`), `task-row-cells.tsx` (`DateCell`, `LateFixes`), `row-keys.ts` :96-103.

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

#[gpui::test]
fn due_day_due_time_schedule_and_estimate_each_save(cx: &mut TestAppContext) {
    // The time picker shows once the task has a due day (`DueTimeValue`); the host here logs
    // edits without applying them, so t1 starts with one.
    let mut tasks: Vec<Task> = (0..3).map(task).collect();
    tasks[1].due_date = Some(utc(2026, 10, 12, 0));
    let (h, host) = mount(cx, snapshot(tasks));
    let log = edits(cx, &host);
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    // The clock reads Fri 9 Oct 2026, 12:00 UTC.
    pick(cx, h, "detail-due", "due-tomorrow");
    pick(cx, h, "detail-due-time", "due-time-17:00");
    pick(cx, h, "add-scheduled", "schedule-tomorrow");
    pick(cx, h, "add-estimate", "estimate-60");
    assert_eq!(
        *log.borrow(),
        vec![
            patch(
                "t1",
                TaskChange {
                    due_on: Some(Some("2026-10-10".into())),
                    due_date: Some(Some(utc(2026, 10, 10, 0))),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t1",
                TaskChange {
                    due_time: Some(Some("17:00".into())),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t1",
                TaskChange {
                    scheduled_at: Some(Some(utc(2026, 10, 10, 9))),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t1",
                TaskChange {
                    estimate_minutes: Some(Some(60)),
                    ..TaskChange::default()
                }
            ),
        ]
    );
}

#[gpui::test]
fn clearing_a_date_saves_nothing_set_not_today(cx: &mut TestAppContext) {
    let mut t = task(1);
    t.due_on = Some("2026-10-12".into());
    t.due_date = Some(utc(2026, 10, 12, 0));
    t.due_time = Some("09:00".into());
    let (h, host) = mount(cx, snapshot(vec![task(0), t]));
    let log = edits(cx, &host);
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    pick(cx, h, "detail-due", "due-none");
    assert_eq!(
        *log.borrow(),
        vec![patch(
            "t1",
            TaskChange {
                due_on: Some(None),
                due_date: Some(None),
                due_time: Some(None),
                ..TaskChange::default()
            }
        )]
    );
}

#[gpui::test]
fn late_fixes_offer_today_and_tomorrow(cx: &mut TestAppContext) {
    let mut t = task(1);
    t.due_on = Some("2026-10-07".into());
    t.due_date = Some(utc(2026, 10, 7, 0));
    let (h, host) = mount(cx, snapshot(vec![task(0), t]));
    let log = edits(cx, &host);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    pick(cx, h, "task-t1-move", "move-today");
    assert_eq!(
        *log.borrow(),
        vec![patch(
            "t1",
            TaskChange {
                due_on: Some(Some("2026-10-09".into())),
                due_date: Some(Some(utc(2026, 10, 9, 0))),
                ..TaskChange::default()
            }
        )]
    );
    act(cx, h, |w, cx| w.click("task-t1-move", cx));
    assert!(
        label(cx, h, "move-tomorrow").is_some(),
        "Tomorrow is offered too"
    );
}

#[gpui::test]
fn s_and_d_open_on_the_cursor_row(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, snapshot((0..3).map(task).collect()));
    let log = edits(cx, &host);
    act(cx, h, |w, cx| w.click("task-t2", cx));
    act(cx, h, |w, cx| w.press("d", cx));
    act(cx, h, |w, cx| w.click("due-today", cx));
    act(cx, h, |w, cx| w.press("s", cx));
    act(cx, h, |w, cx| w.click("schedule-tomorrow", cx));
    assert_eq!(
        *log.borrow(),
        vec![
            patch(
                "t2",
                TaskChange {
                    due_on: Some(Some("2026-10-09".into())),
                    due_date: Some(Some(utc(2026, 10, 9, 0))),
                    ..TaskChange::default()
                }
            ),
            patch(
                "t2",
                TaskChange {
                    scheduled_at: Some(Some(utc(2026, 10, 10, 9))),
                    ..TaskChange::default()
                }
            ),
        ]
    );
}
