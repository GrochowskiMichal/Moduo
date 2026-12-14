//! NT-43 contract (AC10 and AC16 their parts): the pane's Waiting, Blocked by, Blocks and Linked
//! sections. React: `task-detail-collections.tsx` (WaitingSection, BlockedBySection, BlocksSection,
//! BlockerPicker, LinkedSection) and the hub drop in `plan-dnd-host.tsx`.
//!
//! The traps: a cycle is refused before anything is written; a task already linked is not linked again.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task, TaskRelation, TaskWaitingEntry};
use moduo_contracts::vocab::TaskWaitingKind;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::relations::{RelationIntent, RelationsPanel};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};

fn bucket(id: &str) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "Inbox".into(),
        is_system: true,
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

fn task(id: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: "inbox".into(),
        title: format!("Task {id}"),
        position: id.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        ..Task::default()
    }
}

fn relation(blocker: &str, blocked: &str) -> TaskRelation {
    TaskRelation {
        id: format!("r-{blocker}-{blocked}"),
        workspace_id: "w".into(),
        blocker_task_id: blocker.into(),
        blocked_task_id: blocked.into(),
        created_at: "2026-10-01T00:00:00Z".into(),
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

fn snap(relations: Vec<TaskRelation>, waiting: Vec<TaskWaitingEntry>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![task("t1"), task("t2"), task("t3")]),
        buckets: Arc::new(vec![bucket("inbox")]),
        relations: Arc::new(relations),
        waiting: Arc::new(waiting),
        ..Snapshot::default()
    })
}

struct Host {
    panel: Entity<RelationsPanel>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(600.)).h(px(800.)).child(self.panel.clone())
    }
}

type Seen = Rc<RefCell<Vec<RelationIntent>>>;

fn mount(
    cx: &mut TestAppContext,
    s: Arc<Snapshot>,
    links: Vec<String>,
) -> (AnyWindowHandle, Entity<RelationsPanel>, Seen) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, cx| Host {
        panel: cx.new(|_| RelationsPanel::new("t1".into(), s, links)),
    });
    let host = window.root(cx).unwrap();
    let panel = cx.update(|cx| host.read(cx).panel.clone());
    let seen: Seen = Rc::default();
    let k = seen.clone();
    panel.update(cx, |p, _| {
        p.on_intent(move |i, _, _| k.borrow_mut().push(i))
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), panel, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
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

#[gpui::test]
fn add_and_remove_a_waiting_mark(cx: &mut TestAppContext) {
    let waiting = vec![TaskWaitingEntry {
        id: "w1".into(),
        workspace_id: "w".into(),
        task_id: "t1".into(),
        kind: TaskWaitingKind::Text,
        reference: None,
        label: Some("Legal review".into()),
        since: "2026-10-10T00:00:00Z".into(),
        created_by: Some("u1".into()),
        updated_at: String::new(),
    }];
    let (h, _, seen) = mount(cx, snap(vec![], waiting), vec![]);
    assert!(label(cx, h, "relations-waiting-w1")
        .unwrap_or_default()
        .contains("Legal review"));
    act(cx, h, |w, cx| w.click("relations-waiting-add", cx));
    act(cx, h, |w, cx| w.click("relations-waiting-input", cx));
    act(cx, h, |w, cx| w.input("Client sign-off", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(RelationIntent::AddWaiting {
            task_id: "t1".into(),
            label: "Client sign-off".into()
        })
    );
    act(cx, h, |w, cx| w.click("relations-waiting-w1-remove", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(RelationIntent::RemoveWaiting { id: "w1".into() })
    );
}

#[gpui::test]
fn pick_a_blocker_and_the_list_shows_the_marker(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, snap(vec![], vec![]), vec![]);
    act(cx, h, |w, cx| w.click("relations-blocker-add", cx));
    act(cx, h, |w, cx| w.click("relations-blocker-pick-t2", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(RelationIntent::AddBlocker {
            task_id: "t1".into(),
            blocker_id: "t2".into()
        })
    );

    // With the edge written, t1's row in the list carries the Blocked marker; t2's doesn't.
    let s = snap(vec![relation("t2", "t1")], vec![]);
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|cx| {
            let mut l = TaskList::new(s, clock());
            l.set_place("inbox", cx);
            l
        });
        ListHost { list }
    });
    cx.run_until_parked();
    let h2: AnyWindowHandle = window.into();
    assert_eq!(label(cx, h2, "task-t1-blocked").as_deref(), Some("Blocked"));
    assert!(label(cx, h2, "task-t2-blocked").is_none());
}

struct ListHost {
    list: Entity<TaskList>,
}

impl Render for ListHost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(900.)).h(px(700.)).child(self.list.clone())
    }
}

#[gpui::test]
fn a_cycle_is_refused(cx: &mut TestAppContext) {
    // t1 already blocks t2: t2 can't block t1.
    let (h, _, seen) = mount(cx, snap(vec![relation("t1", "t2")], vec![]), vec![]);
    assert!(label(cx, h, "relations-blocks-t2").is_some());
    act(cx, h, |w, cx| w.click("relations-blocker-add", cx));
    act(cx, h, |w, cx| w.click("relations-blocker-pick-t2", cx));
    assert!(seen.borrow().is_empty(), "{:?}", seen.borrow());
    let error = label(cx, h, "relations-error").unwrap_or_default();
    assert!(error.contains("cycle"), "{error}");
}

#[gpui::test]
fn dropping_a_task_on_the_pane_links_it_once(cx: &mut TestAppContext) {
    let (h, panel, seen) = mount(cx, snap(vec![], vec![]), vec!["t3".into()]);
    assert!(label(cx, h, "relations-linked-t3").is_some());
    panel.update(cx, |p, cx| p.drop_task("t2".into(), cx));
    panel.update(cx, |p, cx| p.drop_task("t3".into(), cx));
    panel.update(cx, |p, cx| p.drop_task("t1".into(), cx));
    cx.run_until_parked();
    assert_eq!(
        *seen.borrow(),
        vec![RelationIntent::Link {
            task_id: "t1".into(),
            other_id: "t2".into()
        }]
    );
    // The link shows at once, so a second drop of t2 is refused too.
    panel.update(cx, |p, cx| p.drop_task("t2".into(), cx));
    cx.run_until_parked();
    assert_eq!(seen.borrow().len(), 1);
}
