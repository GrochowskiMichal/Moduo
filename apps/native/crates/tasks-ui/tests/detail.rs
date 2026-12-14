//! NT-20 contract (AC10, AC9 its part): the detail pane reads the selected task. React:
//! `task-detail-panel.tsx` (empty :637, private :565, gone :586, done :523, won't do :546),
//! `task-detail-properties.tsx` and `detail-properties.ts` (the quiet "+ Energy · Scheduled ·
//! Reminder · Estimate · Repeat · Waiting on" line). The brief's four cases.
//!
//! The traps: the pane is its own entity reading one task by id; "gone" only once the rest of the
//! tasks has loaded.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::keys::{CursorNext, KEY_CONTEXT};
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
        cx.bind_keys([KeyBinding::new("j", CursorNext, Some(&p))]);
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

#[gpui::test]
fn the_pane_follows_the_cursor(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, snapshot((0..5).map(task).collect()));
    act(cx, h, |w, cx| w.click("task-t1", cx));
    assert_eq!(
        label(cx, h, "detail-title").as_deref(),
        Some("Task number 1")
    );
    act(cx, h, |w, cx| w.press("j", cx));
    assert_eq!(
        label(cx, h, "detail-title").as_deref(),
        Some("Task number 2")
    );
    assert_eq!(
        label(cx, h, "detail-status").as_deref(),
        Some("Status: To do")
    );
    assert_eq!(
        label(cx, h, "detail-assignee").as_deref(),
        Some("Assignee: Unassigned")
    );
    assert_eq!(
        label(cx, h, "detail-project").as_deref(),
        Some("Project: Acme rebrand")
    );
}

#[gpui::test]
fn gone_and_private_states(cx: &mut TestAppContext) {
    let mut s = (*snapshot((0..3).map(task).collect())).clone();
    s.rest_loaded = false;
    let (h, host) = mount(cx, Arc::new(s.clone()));
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("gone".into()), cx));
    assert_eq!(
        label(cx, h, "detail-private"),
        None,
        "not gone before the rest has loaded"
    );
    s.rest_loaded = true;
    detail.update(cx, |d, cx| d.set_snapshot(Arc::new(s), cx));
    assert_eq!(
        label(cx, h, "detail-private").as_deref(),
        Some("Private item")
    );
    assert_eq!(
        label(cx, h, "detail-title"),
        None,
        "nothing about the task leaks"
    );
}

#[gpui::test]
fn an_empty_selection_shows_the_hint(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, snapshot((0..3).map(task).collect()));
    assert_eq!(
        label(cx, h, "detail-empty").as_deref(),
        Some("Select a task")
    );
}

#[gpui::test]
fn properties_with_no_value_are_offered_under_add_property(cx: &mut TestAppContext) {
    let mut t1 = task(1);
    t1.energy_level = Some(moduo_contracts::vocab::EnergyLevel::High);
    let (h, host) = mount(cx, snapshot(vec![task(0), t1]));
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t0".into()), cx));
    assert_eq!(
        label(cx, h, "detail-add-property").as_deref(),
        Some("Add property: Energy · Scheduled · Reminder · Estimate · Repeat · Waiting on")
    );
    assert_eq!(label(cx, h, "detail-energy"), None);
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    assert_eq!(
        label(cx, h, "detail-energy").as_deref(),
        Some("Energy: High")
    );
    assert_eq!(
        label(cx, h, "detail-add-property").as_deref(),
        Some("Add property: Scheduled · Reminder · Estimate · Repeat · Waiting on")
    );
}

// ---- NT-21: the pane edits status, assignee, team, level, tags, project and section (AC10).

use std::cell::RefCell;
use std::rc::Rc;

use moduo_contracts::model::{ProjectStatus, Tag};
use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusTarget;

fn edits(cx: &mut TestAppContext, host: &Entity<Host>) -> Rc<RefCell<Vec<TaskEdit>>> {
    let log: Rc<RefCell<Vec<TaskEdit>>> = Rc::default();
    let l = log.clone();
    cx.update(|cx| {
        let detail = host.read(cx).detail.clone();
        detail.update(cx, |d, _| d.on_edit(move |e, _, _| l.borrow_mut().push(e)));
    });
    log
}

fn rich() -> Arc<Snapshot> {
    let mut s = (*snapshot((0..3).map(task).collect())).clone();
    s.buckets = Arc::new(vec![bucket("b1", "Acme rebrand"), bucket("b2", "Website")]);
    s.tags = Arc::new(vec![Tag {
        id: "tag1".into(),
        workspace_id: "w".into(),
        owner_id: "u1".into(),
        name: "client".into(),
        color: None,
        created_at: String::new(),
        updated_at: String::new(),
        deleted_at: None,
    }]);
    Arc::new(s)
}

fn pick(cx: &mut TestAppContext, h: AnyWindowHandle, trigger: &'static str, item: &'static str) {
    act(cx, h, |w, cx| w.click(trigger, cx));
    act(cx, h, |w, cx| w.click(item, cx));
}

#[gpui::test]
fn each_property_edits_and_saves(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, rich());
    let log = edits(cx, &host);
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    pick(cx, h, "detail-status", "status-in_progress");
    pick(cx, h, "detail-priority", "priority-high");
    pick(cx, h, "detail-assignee", "assignee-me");
    pick(cx, h, "detail-project", "project-b2");
    pick(cx, h, "detail-tags", "tag-tag1");
    let id = "t1".to_string();
    assert_eq!(
        *log.borrow(),
        vec![
            TaskEdit::Status {
                id: id.clone(),
                target: StatusTarget::Category(TaskStatusCategory::InProgress)
            },
            TaskEdit::Patch {
                id: id.clone(),
                change: TaskChange {
                    priority: Some(Some(PriorityLevel::High)),
                    ..TaskChange::default()
                }
            },
            TaskEdit::Patch {
                id: id.clone(),
                change: TaskChange {
                    assignee_id: Some(Some("u1".into())),
                    ..TaskChange::default()
                }
            },
            TaskEdit::Patch {
                id: id.clone(),
                change: TaskChange {
                    bucket_id: Some("b2".into()),
                    ..TaskChange::default()
                }
            },
            TaskEdit::ToggleTag {
                id,
                tag_id: "tag1".into()
            },
        ]
    );
}

#[gpui::test]
fn a_status_of_another_projects_set_is_mapped_by_category(cx: &mut TestAppContext) {
    let status = |id: &str, project: &str, name: &str| ProjectStatus {
        id: id.into(),
        workspace_id: "w".into(),
        project_id: Some(project.into()),
        category: TaskStatusCategory::InProgress,
        name: name.into(),
        position: 0.0,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let mut s = (*rich()).clone();
    s.statuses = Arc::new(vec![
        status("building", "b1", "Building"),
        status("review", "b2", "In review"),
    ]);
    let mut t = task(1);
    // Moved from b2 with b2's status: it reads as b1's status of the same category.
    t.status = moduo_contracts::vocab::TaskStatus::InProgress;
    t.status_category = Some(TaskStatusCategory::InProgress);
    t.status_id = Some("review".into());
    s.tasks = Arc::new(vec![t]);
    let (h, host) = mount(cx, Arc::new(s));
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t1".into()), cx));
    assert_eq!(
        label(cx, h, "detail-status").as_deref(),
        Some("Status: Building")
    );
    act(cx, h, |w, cx| w.click("detail-status", cx));
    assert!(
        label(cx, h, "status-building").is_some(),
        "the menu offers this project's statuses"
    );
    assert!(
        label(cx, h, "status-review").is_none(),
        "not another project's"
    );
}

#[gpui::test]
fn a_new_tag_is_created_by_name_and_attached(cx: &mut TestAppContext) {
    let (h, host) = mount(cx, rich());
    let log = edits(cx, &host);
    let detail = host.read_with(cx, |h, _| h.detail.clone());
    detail.update(cx, |d, cx| d.set_task(Some("t2".into()), cx));
    act(cx, h, |w, cx| w.click("detail-tag-field", cx));
    act(cx, h, |w, cx| w.input("urgent", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        *log.borrow(),
        vec![TaskEdit::CreateTag {
            id: "t2".into(),
            name: "urgent".into()
        }]
    );
    // An existing tag's name attaches that tag instead of making a second one.
    act(cx, h, |w, cx| w.click("detail-tag-field", cx));
    act(cx, h, |w, cx| w.input("Client", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        log.borrow().last(),
        Some(&TaskEdit::ToggleTag {
            id: "t2".into(),
            tag_id: "tag1".into()
        })
    );
}
