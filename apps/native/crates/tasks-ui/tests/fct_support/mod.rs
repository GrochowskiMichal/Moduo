//! What the drawing tests of Focus, Time and Capture (fct) share: a tiny `TasksHost`, mounting a view
//! headless, settling, finding, clicking and pressing keys.
#![allow(dead_code)]

use moduo_tasks_core::table::Table;
use std::collections::HashMap;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_contracts::model::{Bucket, Task, TaskQueueEntry};
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{TasksHost, TasksIntent, TasksUi};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime};

/// The window state: one Tasks slice and the intents it handed over.
pub struct Host {
    pub t: TasksUi,
    pub ran: Vec<TasksIntent>,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

pub fn bucket(id: &str, name: &str) -> Bucket {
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

pub fn inbox() -> Bucket {
    Bucket {
        is_system: true,
        ..bucket("inbox", "Inbox")
    }
}

pub fn task(id: &str, bucket: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w".into(),
        bucket_id: bucket.into(),
        title: format!("Task {id}"),
        position: id.into(),
        assignee_id: Some("u1".into()),
        status_category: Some(TaskStatusCategory::Todo),
        ..Task::default()
    }
}

pub fn entry(task_id: &str, position: &str) -> TaskQueueEntry {
    TaskQueueEntry {
        id: format!("q-{task_id}"),
        workspace_id: "w".into(),
        user_id: "u1".into(),
        task_id: task_id.into(),
        position: position.into(),
        queued_at: String::new(),
        updated_at: String::new(),
    }
}

pub fn snapshot(
    tasks: Vec<Task>,
    queue: Vec<TaskQueueEntry>,
    attachments: HashMap<String, usize>,
) -> Arc<Snapshot> {
    Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            rest_loaded: true,
            tasks: Table::from(tasks),
            buckets: Arc::new(vec![
                inbox(),
                bucket("b1", "Website"),
                bucket("b2", "Mobile app"),
            ]),
            queue: Arc::new(queue),
            attachment_counts: Arc::new(attachments),
            ..Snapshot::default()
        }
        .indexed(),
    )
}

pub fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(13, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

/// A Tasks state on `snap`, looking at `place`, settled.
pub fn tasks_on(snap: Arc<Snapshot>, place: &str) -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(snap);
    t.pick(place);
    t.flush();
    t.take_intents();
    t
}

/// The old GPUI tests' host size.
pub const WINDOW: (f32, f32) = (900.0, 800.0);

pub fn mount(t: TasksUi, view: fn(&Host, &mut Cx<Host>) -> El) -> Runtime<Host> {
    let mut rt = Runtime::new(
        Host { t, ran: Vec::new() },
        view,
        WINDOW,
        Env::new(true, 2.0),
    );
    settle(&mut rt);
    rt
}

/// Runs frames until entrances and exits settle.
pub fn settle<S: 'static>(rt: &mut Runtime<S>) {
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
}

/// The live (mounted, not leaving) element keyed `key`.
pub fn live<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

/// The element keyed `key`, or a panic naming it.
pub fn el<S: 'static>(rt: &Runtime<S>, key: &str) -> ElementInfo {
    live(rt, key).unwrap_or_else(|| panic!("no {key}"))
}

pub fn label<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<String> {
    live(rt, key).and_then(|e| e.label)
}

/// [x, y, w, h].
pub fn rect<S: 'static>(rt: &Runtime<S>, key: &str) -> [f32; 4] {
    el(rt, key).rect
}

/// The key of the focused element.
pub fn focused<S: 'static>(rt: &Runtime<S>) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.focused && !e.exiting)
        .and_then(|e| e.key)
}

/// A left click at the middle of `key`, then settles.
pub fn click<S: 'static>(rt: &mut Runtime<S>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

/// A key press with modifiers, then settles.
pub fn press<S: 'static>(rt: &mut Runtime<S>, key: Key, mods: Mods) {
    rt.key(KeyEvent { key, mods });
    settle(rt);
}

pub fn letter(c: &str) -> Key {
    Key::Text(c.into())
}

/// Changes the window state, then settles.
pub fn act(rt: &mut Runtime<Host>, f: impl FnOnce(&mut Host)) {
    rt.update(|s, _| f(s));
    settle(rt);
}

/// Reads something from the window state.
pub fn read<T: 'static>(rt: &mut Runtime<Host>, f: impl FnOnce(&Host) -> T) -> T {
    let mut out = None;
    rt.update(|s, _| out = Some(f(s)));
    out.expect("update ran")
}

pub fn close(a: f32, b: f32) -> bool {
    (a - b).abs() < 0.5
}

/// The intents handed to the host since the last call.
pub fn ran(rt: &mut Runtime<Host>) -> Vec<TasksIntent> {
    let mut out = Vec::new();
    rt.update(|s, _| out = std::mem::take(&mut s.ran));
    out
}
