//! NT-30 contract (AC12 its part): / focuses search and F opens the filter menu; a filter or search
//! that hides every task says "No tasks match" with "Clear filters"; search asks the server when the
//! device copy doesn't hold everything. React: `use-tasks-filters.tsx`, `task-search-field.tsx`,
//! `task-view-states.tsx` (`TasksNoMatch`).

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::{
    CursorNext, FocusSearch, OpenDue, OpenFilter, OpenSchedule, KEY_CONTEXT,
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
            KeyBinding::new("/", FocusSearch, Some(&p)),
            KeyBinding::new("f", OpenFilter, Some(&p)),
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
fn slash_focuses_search_f_opens_the_filter_menu(cx: &mut TestAppContext) {
    let (h, _host) = mount(cx, snapshot((0..3).map(task).collect()));
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("/", cx));
    let focused = cx
        .update_window(h, |_, w, cx| {
            w.render_frame(cx);
            w.try_find("task-search").and_then(|n| n.focused())
        })
        .unwrap();
    assert_eq!(focused, Some(true), "/ focuses the search field");
    act(cx, h, |w, cx| w.press("escape", cx));
    act(cx, h, |w, cx| w.click("task-t1", cx));
    act(cx, h, |w, cx| w.press("f", cx));
    assert!(
        label(cx, h, "filter-priority-high").is_some(),
        "F opens the filter menu"
    );
}

#[gpui::test]
fn no_match_offers_to_clear(cx: &mut TestAppContext) {
    let (h, _host) = mount(cx, snapshot((0..3).map(task).collect()));
    act(cx, h, |w, cx| w.click("task-search", cx));
    act(cx, h, |w, cx| w.input("zebra", cx));
    assert_eq!(
        label(cx, h, "filters-no-match").as_deref(),
        Some("No tasks match")
    );
    act(cx, h, |w, cx| w.click("filters-clear", cx));
    assert!(label(cx, h, "filters-no-match").is_none());
    assert!(
        cx.update_window(h, |_, w, cx| {
            w.render_frame(cx);
            w.try_find("task-t1").is_some()
        })
        .unwrap(),
        "the rows are back"
    );
}

#[gpui::test]
fn search_asks_the_server_when_the_copy_is_truncated(cx: &mut TestAppContext) {
    let mut s = (*snapshot((0..3).map(task).collect())).clone();
    s.rest_loaded = false;
    let (h, host) = mount(cx, Arc::new(s));
    let asked: Rc<RefCell<Vec<String>>> = Rc::default();
    let a = asked.clone();
    let list = host.read_with(cx, |h, _| h.list.clone());
    list.update(cx, |l, _| {
        l.on_server_search(move |q, _, _| a.borrow_mut().push(q))
    });
    act(cx, h, |w, cx| w.click("task-search", cx));
    act(cx, h, |w, cx| w.input("quokka", cx));
    assert_eq!(asked.borrow().last().map(String::as_str), Some("quokka"));
    // Server matches show even when the copy doesn't hold them.
    let mut found = task(7);
    found.title = "A quokka sighting".into();
    list.update(cx, |l, cx| {
        l.set_server_matches("quokka", vec![found.id.clone()], cx)
    });
}
