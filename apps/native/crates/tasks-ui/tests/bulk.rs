//! NT-31 contract (AC9, AC17 its part): several tasks can be selected (⇧-click range, ⌘-click
//! toggle, ⇧J and ⇧K, ⌘A), the right pane becomes the bulk panel, and the bulk keys act on the whole
//! selection, once. React: `selection.ts`, `use-task-selection.ts`, `list-keys.ts` :99-107,
//! `use-bulk-actions.tsx` (keys :213), `bulk-panel.tsx`.
//!
//! The traps: the view hands its visible order with each gesture (the selection keeps none of its
//! own), and while several are selected the single-row keys that make no sense (s, e) are
//! swallowed.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::keys::{
    AssignToMe, BulkDelete, ClearCursor, CursorNext, DeleteTask, EditTitle, ExtendNext, ExtendPrev,
    OpenSchedule, OpenStatus, SelectAll, ToggleDone, KEY_CONTEXT,
};
use moduo_tasks_ui::list::{BulkIntent, TaskList};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, KeyBinding, Modifiers,
    SharedString, TestAppContext, Window,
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

fn snapshot() -> Arc<Snapshot> {
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        tasks: Arc::new((0..6).map(task).collect()),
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

fn bind(cx: &mut App) {
    let p = format!("{KEY_CONTEXT} && !Input");
    cx.bind_keys([
        KeyBinding::new("j", CursorNext, Some(&p)),
        KeyBinding::new("escape", ClearCursor, Some(&p)),
        KeyBinding::new("shift-j", ExtendNext, Some(&p)),
        KeyBinding::new("shift-down", ExtendNext, Some(&p)),
        KeyBinding::new("shift-k", ExtendPrev, Some(&p)),
        KeyBinding::new("shift-up", ExtendPrev, Some(&p)),
        KeyBinding::new("cmd-a", SelectAll, Some(&p)),
        KeyBinding::new("space", ToggleDone, Some(&p)),
        KeyBinding::new("x", ToggleDone, Some(&p)),
        KeyBinding::new("e", EditTitle, Some(&p)),
        KeyBinding::new("s", OpenSchedule, Some(&p)),
        KeyBinding::new("i", AssignToMe, Some(&p)),
        KeyBinding::new("shift-s", OpenStatus, Some(&p)),
        KeyBinding::new("backspace", BulkDelete, Some(&p)),
        KeyBinding::new("cmd-backspace", DeleteTask, Some(&p)),
    ]);
}

type Selected = Rc<RefCell<Vec<String>>>;
type Bulk = Rc<RefCell<Vec<BulkIntent>>>;

fn mount(cx: &mut TestAppContext) -> (AnyWindowHandle, Entity<Host>, Selected, Bulk) {
    cx.update(moduo_ui::init);
    cx.update(bind);
    let snap = snapshot();
    let window = cx.add_window(move |_, cx| {
        let list = cx.new(|_| TaskList::new(snap.clone(), clock()));
        let detail = cx.new(|_| TaskDetail::new(snap, clock()));
        Host { list, detail }
    });
    let host = window.root(cx).unwrap();
    let selected: Selected = Rc::default();
    let bulk: Bulk = Rc::default();
    let (h, h2, s, b) = (host.clone(), host.clone(), selected.clone(), bulk.clone());
    cx.update(|cx| {
        let list = host.read(cx).list.clone();
        list.update(cx, |l, _| {
            l.on_cursor(move |id, _, cx| {
                h.update(cx, |h, cx| {
                    h.list.update(cx, |l, cx| l.set_cursor(id.clone(), cx));
                    h.detail.update(cx, |d, cx| d.set_task(id, cx));
                });
            });
            l.on_selection(move |ids, _, cx| {
                *s.borrow_mut() = ids.clone();
                h2.update(cx, |h, cx| {
                    h.detail.update(cx, |d, cx| d.set_selection(ids, cx))
                });
            });
            l.on_bulk(move |intent, _, _| b.borrow_mut().push(intent));
        });
    });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), host, selected, bulk)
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

fn sorted(s: &Selected) -> Vec<String> {
    let mut v = s.borrow().clone();
    v.sort();
    v
}

fn ids(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn cmd() -> Modifiers {
    Modifiers {
        platform: true,
        ..Modifiers::default()
    }
}

fn shift() -> Modifiers {
    Modifiers {
        shift: true,
        ..Modifiers::default()
    }
}

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> Option<String> {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn row_selected(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).and_then(|n| n.selected()) == Some(true)
    })
    .unwrap()
}

#[gpui::test]
fn range_toggle_extend_and_select_all(cx: &mut TestAppContext) {
    let (h, _host, selected, _) = mount(cx);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    assert!(
        selected.borrow().is_empty(),
        "a click selects one: the cursor, no set"
    );

    // ⇧-click: the range from the cursor, in the view's order.
    act(cx, h, |w, cx| {
        w.click_with_modifiers("task-t3", shift(), cx)
    });
    assert_eq!(sorted(&selected), ids(&["t1", "t2", "t3"]));
    assert!(
        row_selected(cx, h, "task-t2"),
        "a row in the range is drawn selected"
    );
    assert_eq!(label(cx, h, "bulk-title").as_deref(), Some("3 tasks"));
    assert!(label(cx, h, "bulk-panel").is_some() || label(cx, h, "bulk-title").is_some());

    // ⌘-click takes one out, and adds one.
    act(cx, h, |w, cx| w.click_with_modifiers("task-t2", cmd(), cx));
    assert_eq!(sorted(&selected), ids(&["t1", "t3"]));
    act(cx, h, |w, cx| w.click_with_modifiers("task-t5", cmd(), cx));
    assert_eq!(sorted(&selected), ids(&["t1", "t3", "t5"]));

    // Esc goes back to the cursor alone.
    press(cx, h, "escape");
    assert!(selected.borrow().is_empty());
    assert!(
        label(cx, h, "bulk-title").is_none(),
        "the panel is one task's again"
    );

    // ⇧J grows the range from the cursor, ⇧K shrinks it.
    act(cx, h, |w, cx| w.click("task-t2", cx));
    press(cx, h, "shift-j");
    press(cx, h, "shift-j");
    assert_eq!(sorted(&selected), ids(&["t2", "t3", "t4"]));
    press(cx, h, "shift-k");
    assert_eq!(sorted(&selected), ids(&["t2", "t3"]));

    // ⌘A: every task the view shows.
    press(cx, h, "cmd-a");
    assert_eq!(
        sorted(&selected),
        ids(&["t0", "t1", "t2", "t3", "t4", "t5"])
    );
    assert_eq!(label(cx, h, "bulk-title").as_deref(), Some("6 tasks"));
}

#[gpui::test]
fn each_bulk_key_acts_once_on_all(cx: &mut TestAppContext) {
    let (h, _host, selected, bulk) = mount(cx);
    act(cx, h, |w, cx| w.click("task-t0", cx));
    act(cx, h, |w, cx| {
        w.click_with_modifiers("task-t2", shift(), cx)
    });
    assert_eq!(sorted(&selected), ids(&["t0", "t1", "t2"]));
    let all = ids(&["t0", "t1", "t2"]);

    press(cx, h, "space");
    press(cx, h, "i");
    press(cx, h, "backspace");
    // One task's own keys are swallowed while several are selected.
    press(cx, h, "e");
    press(cx, h, "s");
    let got = bulk.borrow().clone();
    assert_eq!(
        got,
        vec![
            BulkIntent::Change {
                ids: all.clone(),
                change: BulkChange::Complete
            },
            BulkIntent::Change {
                ids: all.clone(),
                change: BulkChange::Assign(Some("u1".into()))
            },
            BulkIntent::Delete(all.clone()),
        ],
        "each key once, on every selected task, in the view's order"
    );
    assert!(
        cx.update_window(h, |_, w, cx| {
            w.render_frame(cx);
            ["t0", "t1", "t2"].iter().all(|id| {
                w.try_find(SharedString::from(format!("task-{id}-editing")))
                    .is_none()
                    && w.try_find(SharedString::from(format!("task-{id}-picker")))
                        .is_none()
            })
        })
        .unwrap(),
        "e and s open nothing"
    );

    // ⇧S opens the status menu for the selection; a pick is one change on all.
    press(cx, h, "shift-s");
    act(cx, h, |w, cx| w.click("bulk-status-done", cx));
    assert_eq!(
        bulk.borrow().last(),
        Some(&BulkIntent::Change {
            ids: all,
            change: BulkChange::Status(moduo_tasks_core::statuses::StatusTarget::Category(
                moduo_contracts::vocab::TaskStatusCategory::Done
            ))
        })
    );
}
