//! Recently deleted drawn headless (old `misc.rs` `recently_deleted_*`): its rows by key and
//! label, a project as one row, Restore, and Delete forever only through its alert.

use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::trash::{TasksTrash, TrashKind, TrashedBucket, TrashedTask};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::intent::{TasksIntent, TrashIntent};
use moduo_tasks_ui::trash::trash_view;
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksHost, TasksUi};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Cx, El, Env, Runtime};
use serde_json::json;

struct Host {
    t: TasksUi,
    ran: Vec<TasksIntent>,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = trash_view::<Host>(&s.t, &mut ov);
    root(body, ov)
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

fn inbox() -> moduo_contracts::model::Bucket {
    moduo_contracts::task_rows::bucket_row_to_model(&json!({
        "id": "inbox", "workspace_id": "w", "owner_id": "u1", "name": "Inbox", "is_system": true,
        "position": "a", "created_at": "", "updated_at": "", "deleted_at": null,
    }))
    .unwrap()
}

fn trash() -> TasksTrash {
    TasksTrash {
        buckets: vec![TrashedBucket {
            id: "mkt".into(),
            name: "Marketing".into(),
            color: Some("teal".into()),
            deleted_at: Some("2026-10-08T12:00:00Z".into()),
            batch_id: Some("b1".into()),
            moved_task_ids: vec![],
        }],
        tasks: vec![
            TrashedTask {
                id: "m1".into(),
                title: "Brief".into(),
                bucket_id: "mkt".into(),
                deleted_at: Some("2026-10-08T12:00:00Z".into()),
                batch_id: Some("b1".into()),
            },
            TrashedTask {
                id: "solo".into(),
                title: "Call Ola".into(),
                bucket_id: "inbox".into(),
                deleted_at: Some("2026-10-09T06:00:00Z".into()),
                batch_id: None,
            },
        ],
    }
}

fn mount(with: Option<TasksTrash>) -> Runtime<Host> {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "u1".into(),
            loaded: true,
            buckets: Arc::new(vec![inbox()]),
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.act(|t| t.pick("trash"));
    if let Some(tr) = with {
        t.reply(Reply::Trash(tr));
    }
    t.take_intents();
    let mut rt = Runtime::new(
        Host { t, ran: Vec::new() },
        view,
        (1280.0, 800.0),
        Env::new(true, 2.0),
    );
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..40 {
        rt.frame(1.0 / 60.0);
    }
}

fn live(rt: &Runtime<Host>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn shown(rt: &Runtime<Host>, key: &str) -> bool {
    live(rt, key).is_some()
}

fn click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

#[test]
fn empty_trash_says_nothing_here() {
    let rt = mount(None);
    assert_eq!(
        live(&rt, "trash-title").and_then(|e| e.label).as_deref(),
        Some("Recently deleted")
    );
    assert!(shown(&rt, "trash-empty"));
    assert!(!shown(&rt, "trash-list"));
}

#[test]
fn rows_restore_and_delete_forever_through_the_alert() {
    let mut rt = mount(Some(trash()));
    assert!(shown(&rt, "trash-list"));
    assert_eq!(
        live(&rt, "trash-solo").and_then(|e| e.label).as_deref(),
        Some("Call Ola")
    );
    assert!(shown(&rt, "trash-mkt"), "the project is one row");
    assert!(
        !shown(&rt, "trash-m1"),
        "its finished task comes back with it, not on its own"
    );

    click(&mut rt, "trash-restore-solo");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Trash(TrashIntent::Restore {
            kind: TrashKind::Task,
            id: "solo".into(),
            label: "Call Ola".into(),
        }))
    );

    click(&mut rt, "trash-delete-mkt");
    assert!(shown(&rt, "trash-confirm"), "Delete forever asks first");
    assert_eq!(
        rt.state.ran.len(),
        1,
        "nothing is deleted before the answer"
    );
    click(&mut rt, "trash-confirm-cancel");
    assert!(!shown(&rt, "trash-confirm"));
    assert_eq!(rt.state.ran.len(), 1, "Cancel deletes nothing");

    click(&mut rt, "trash-delete-mkt");
    click(&mut rt, "trash-confirm-action");
    assert_eq!(
        rt.state.ran.last(),
        Some(&TasksIntent::Trash(TrashIntent::DeleteForever {
            kind: TrashKind::Bucket,
            id: "mkt".into(),
        }))
    );
    assert!(!shown(&rt, "trash-confirm"));
}
