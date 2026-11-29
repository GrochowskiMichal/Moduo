//! NT-18 contract (AC7): grouping, folds and the sticky header; a fold reset keeps the selected
//! task's group open; → and ← expand and collapse subtasks. React: `task-list-view.tsx` :457-631
//! (groups, the Backlog line), :1814 (sticky indexes), :1867-1942 (headers),
//! `task-list-parts.tsx` (`ListGroupHeader`, `BacklogLine`), `list-keys.ts` :113-116.
//!
//! The traps: no grouping is `GroupBy::None` (one group "all"); the sticky header is the
//! `VirtualStack` overlay and takes the same press as the in-flow one; folds are remembered per
//! workspace, place and grouping.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::GroupBy;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::{CollapseRow, CursorNext, ExpandRow, KEY_CONTEXT};
use moduo_tasks_ui::list::TaskList;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::{TestQueryExt as _, TestWindowExt as _};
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
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1000.)).h(px(700.)).child(self.list.clone())
    }
}

fn mount(cx: &mut TestAppContext, snap: Arc<Snapshot>) -> (AnyWindowHandle, Entity<TaskList>) {
    cx.update(moduo_ui::init);
    let list = cx.new(|_| TaskList::new(snap, clock()));
    let l = list.clone();
    let window = cx.add_window(move |_, _| Host { list: l });
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), list)
}

fn frame(cx: &mut TestAppContext, h: AnyWindowHandle) {
    cx.update_window(h, |_, w, cx| w.render_frame(cx)).unwrap();
}

fn bucket2() -> Bucket {
    bucket("b2", "Website")
}

fn two_projects(n: usize) -> Arc<Snapshot> {
    let tasks: Vec<Task> = (0..n)
        .map(|i| Task {
            bucket_id: if i < n / 2 { "b1".into() } else { "b2".into() },
            ..task(i)
        })
        .collect();
    let mut s = (*snapshot(tasks)).clone();
    s.buckets = Arc::new(vec![bucket("b1", "Acme rebrand"), bucket2()]);
    Arc::new(s)
}

fn bind(cx: &mut TestAppContext) {
    cx.update(|cx| {
        let p = format!("{KEY_CONTEXT} && !Input");
        cx.bind_keys([
            KeyBinding::new("j", CursorNext, Some(&p)),
            KeyBinding::new("right", ExpandRow, Some(&p)),
            KeyBinding::new("left", CollapseRow, Some(&p)),
        ]);
    });
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

/// The list's own cursor owner: hands each gesture straight back.
fn self_owned(cx: &mut TestAppContext, list: &Entity<TaskList>) {
    let l = list.clone();
    list.update(cx, |list, _| {
        list.on_cursor(move |id, _, cx| l.update(cx, |l, cx| l.set_cursor(id, cx)));
    });
}

#[gpui::test]
fn grouping_folds_and_the_sticky_header(cx: &mut TestAppContext) {
    let (h, list) = mount(cx, two_projects(200));
    list.update(cx, |l, cx| l.set_group_by(GroupBy::Bucket, cx));
    let folds: Rc<RefCell<Vec<(String, bool)>>> = Rc::default();
    let f = folds.clone();
    list.update(cx, |l, _| {
        l.on_fold(move |id, folded, _, _| f.borrow_mut().push((id, folded)))
    });
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        let header = w.try_find("group-b1").expect("a header per project");
        assert!(header.visible());
        assert_eq!(header.label().as_deref(), Some("Acme rebrand"));
    })
    .unwrap();

    // Folding the first project hides its rows and brings the second's up.
    act(cx, h, |w, cx| w.click("group-b1", cx));
    assert_eq!(
        *folds.borrow(),
        vec![("b1".to_string(), true)],
        "the fold is reported to be kept"
    );
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-t0").is_none(), "a folded group's rows go");
        assert!(w.try_find("group-b2").is_some_and(|n| n.visible()));
        assert!(
            w.try_find("task-t100").is_some(),
            "the next group's rows follow"
        );
    })
    .unwrap();
    act(cx, h, |w, cx| w.click("group-b1", cx));
    assert!(
        cx.update_window(h, |_, w, _| w.try_find("task-t0").is_some())
            .unwrap(),
        "unfolds"
    );

    // Scrolled into the first group, its header stays on top (the sticky overlay).
    self_owned(cx, &list);
    list.update(cx, |l, cx| l.set_cursor(Some("t90".into()), cx));
    frame(cx, h);
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        assert!(
            w.try_find("task-t0").is_none(),
            "scrolled past the first rows"
        );
        assert!(
            w.try_find("group-b1").is_some_and(|n| n.visible()),
            "the header sticks"
        );
    })
    .unwrap();

    // Remembered folds come back folded.
    let saved: FoldChoices = [("b2".to_string(), true)].into_iter().collect();
    list.update(cx, |l, cx| l.set_folds(saved, cx));
    list.update(cx, |l, cx| l.set_cursor(Some("t0".into()), cx));
    frame(cx, h);
    frame(cx, h);
    cx.update_window(h, |_, w, _| assert!(w.try_find("task-t100").is_none()))
        .unwrap();
}

#[gpui::test]
fn a_fold_reset_keeps_the_selected_tasks_group_open(cx: &mut TestAppContext) {
    let (h, list) = mount(cx, two_projects(20));
    list.update(cx, |l, cx| l.set_group_by(GroupBy::Bucket, cx));
    self_owned(cx, &list);
    let saved: FoldChoices = [("b2".to_string(), true)].into_iter().collect();
    list.update(cx, |l, cx| l.set_folds(saved, cx));
    // A deep link (or the panel) selects a task in the folded group: the group opens for it.
    list.update(cx, |l, cx| l.set_cursor(Some("t15".into()), cx));
    frame(cx, h);
    frame(cx, h);
    cx.update_window(h, |_, w, _| {
        let row = w
            .try_find("task-t15")
            .expect("the selected task's row is there");
        assert_eq!(row.selected(), Some(true));
    })
    .unwrap();
}

#[gpui::test]
fn right_and_left_expand_and_collapse_subtasks(cx: &mut TestAppContext) {
    let mut tasks: Vec<Task> = (0..5).map(task).collect();
    tasks.push(Task {
        parent_id: Some("t1".into()),
        ..task(10)
    });
    tasks.push(Task {
        parent_id: Some("t1".into()),
        ..task(11)
    });
    let (h, list) = mount(cx, snapshot(tasks));
    bind(cx);
    self_owned(cx, &list);
    act(cx, h, |w, cx| w.click("task-t1", cx));
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-t10").is_none(), "subtasks start folded")
    })
    .unwrap();
    act(cx, h, |w, cx| w.press("right", cx));
    cx.update_window(h, |_, w, _| {
        assert!(
            w.try_find("task-t10").is_some() && w.try_find("task-t11").is_some(),
            "→ shows them"
        );
    })
    .unwrap();
    act(cx, h, |w, cx| w.press("j", cx));
    assert_eq!(
        list.read_with(cx, |l, _| l.cursor().map(String::from))
            .as_deref(),
        Some("t10"),
        "j walks into them"
    );
    act(cx, h, |w, cx| w.press("left", cx));
    assert_eq!(
        list.read_with(cx, |l, _| l.cursor().map(String::from))
            .as_deref(),
        Some("t1"),
        "← on a subtask goes to its parent"
    );
    act(cx, h, |w, cx| w.press("left", cx));
    cx.update_window(h, |_, w, _| {
        assert!(w.try_find("task-t10").is_none(), "← folds them")
    })
    .unwrap();
}
