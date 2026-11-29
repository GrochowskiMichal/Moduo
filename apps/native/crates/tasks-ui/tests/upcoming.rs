//! NT-36 contract (AC15 its part): the Upcoming place lists dated tasks in day buckets (Earlier
//! first), ⌥← / ⌥→ move the cursor's task a day (a week with ⇧), and with nothing dated it says
//! so. React: `upcoming-view.tsx` (keys :258), `upcoming.ts`, `view-empty-states.tsx` :14.
//!
//! The trap: the buckets follow the device's day (the List's clock), never the UTC day.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{DayEarlier, DayLater, WeekEarlier, WeekLater, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, TestAppContext,
    Window,
};

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Acme".into(),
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

/// Due on Oct `day`, 2026 (the clock is Oct 9).
fn due(id: &str, day: i8) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "b1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        due_date: Some(format!("2026-10-{day:02}T00:00:00.000Z")),
        ..Task::default()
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

struct Host {
    list: Entity<TaskList>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(800.)).child(self.list.clone())
    }
}

type Drops = Rc<RefCell<Vec<BulkWrite>>>;

fn mount(cx: &mut TestAppContext, tasks: Vec<Task>) -> (AnyWindowHandle, Drops) {
    cx.update(moduo_ui::init);
    cx.update(|cx: &mut App| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("alt-right", DayLater, Some(&p)),
            KeyBinding::new("alt-left", DayEarlier, Some(&p)),
            KeyBinding::new("alt-shift-right", WeekLater, Some(&p)),
            KeyBinding::new("alt-shift-left", WeekEarlier, Some(&p)),
        ]);
    });
    let snap = Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("b1")]),
        ..Snapshot::default()
    });
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(snap, clock());
            l.set_place("upcoming", cx);
            l
        });
        Host { list }
    });
    let host = window.root(cx).unwrap();
    let drops: Drops = Rc::default();
    let (d, h) = (drops.clone(), host.clone());
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_drop(move |w, _, _| d.borrow_mut().push(w));
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| h.list.update(cx, |l, cx| l.set_cursor(id, cx)));
            });
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), drops)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn top(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<f32> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).map(|n| f32::from(n.bounds().origin.y))
    })
    .unwrap()
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

#[gpui::test]
fn day_buckets_overdue_first(cx: &mut TestAppContext) {
    let (h, _) = mount(
        cx,
        vec![due("late", 7), due("tomorrow", 10), due("today", 9)],
    );
    let (earlier, today, tomorrow) = (
        top(cx, h, "group-earlier").expect("Earlier shows with work in it"),
        top(cx, h, "group-today").expect("Today always shows"),
        top(cx, h, "group-tomorrow").expect("Tomorrow always shows"),
    );
    assert!(
        earlier < today && today < tomorrow,
        "{earlier} {today} {tomorrow}"
    );
    let late = top(cx, h, "task-late").unwrap();
    assert!(
        late > earlier && late < today,
        "the late task sits under Earlier"
    );
    assert!(
        top(cx, h, "group-day6").is_some(),
        "the seven days always show"
    );
    assert!(
        top(cx, h, "group-later").is_none(),
        "Later only with work in it"
    );
}

#[gpui::test]
fn alt_arrows_reschedule_by_a_day_with_shift_by_a_week(cx: &mut TestAppContext) {
    let (h, drops) = mount(cx, vec![due("t", 10)]);
    act(cx, h, |w, cx| w.click("task-t", cx));
    act(cx, h, |w, cx| w.press("alt-right", cx));
    act(cx, h, |w, cx| w.press("alt-shift-right", cx));
    act(cx, h, |w, cx| w.press("alt-left", cx));
    act(cx, h, |w, cx| w.press("alt-shift-left", cx));
    let got: Vec<(String, Option<Option<String>>)> = drops
        .borrow()
        .iter()
        .map(|w| (w.task_id.clone(), w.due_date.clone()))
        .collect();
    let day = |d: &str| Some(Some(format!("2026-{d}T00:00:00.000Z")));
    assert_eq!(
        got,
        vec![
            ("t".to_string(), day("10-11")),
            ("t".to_string(), day("10-17")),
            ("t".to_string(), day("10-09")),
            ("t".to_string(), day("10-03")),
        ],
        "each move from where the task is now (the host doesn't apply them)"
    );
}

#[gpui::test]
fn the_empty_state(cx: &mut TestAppContext) {
    let mut undated = due("u", 10);
    undated.due_date = None;
    let (h, _) = mount(cx, vec![undated]);
    assert_eq!(
        label(cx, h, "upcoming-empty").as_deref(),
        Some("Nothing dated yet")
    );
}
