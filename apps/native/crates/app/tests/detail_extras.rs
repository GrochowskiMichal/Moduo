//! NT-52 (AC16 and AC10 their parts): the detail pane mounts the repeat editor and the relations
//! sections, and their intents reach the app as Tasks edits; the new ops go out with the web app's
//! rpc names and `p_*` arguments.
//!
//! The traps: a recurrence write is a field write (the write plan's), never a side door; the move
//! dialog's choice is per occurrence; a cycle is refused before anything is written; a drop links once.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_contracts::model::{Bucket, Task, TaskRelation, TaskWaitingEntry};
use moduo_contracts::vocab::TaskWaitingKind;
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_commands::{ClientServer, CommandServer, DetailOp};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::detail::TaskDetail;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use serde_json::{json, Value};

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
    let mut t1 = task("t1");
    t1.recurrence = Some(json!({"rrule": "FREQ=WEEKLY", "dtstart": "2026-10-14T09:00:00Z"}));
    Arc::new(Snapshot {
        workspace_id: "w".into(),
        user_id: "u1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![t1, task("t2"), task("t3")]),
        buckets: Arc::new(vec![bucket("inbox")]),
        relations: Arc::new(relations),
        waiting: Arc::new(waiting),
        ..Snapshot::default()
    })
}

struct Host {
    detail: Entity<TaskDetail>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(640.)).h(px(2400.)).child(self.detail.clone())
    }
}

type Seen = Rc<RefCell<Vec<TaskEdit>>>;

fn mount(cx: &mut TestAppContext, s: Arc<Snapshot>) -> (AnyWindowHandle, Entity<TaskDetail>, Seen) {
    cx.update(moduo_ui::init);
    let window = cx.add_window(|_, cx| Host {
        detail: cx.new(|cx| {
            let mut d = TaskDetail::new(s, clock());
            d.set_task(Some("t1".into()), cx);
            d
        }),
    });
    let host = window.root(cx).unwrap();
    let detail = cx.update(|cx| host.read(cx).detail.clone());
    let seen: Seen = Rc::default();
    let k = seen.clone();
    detail.update(cx, |d, _| d.on_edit(move |e, _, _| k.borrow_mut().push(e)));
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    cx.run_until_parked();
    (window.into(), detail, seen)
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

fn render(cx: &mut TestAppContext, h: AnyWindowHandle) {
    act(cx, h, |_, _| {});
}

#[gpui::test]
fn repeat_row_opens_the_editor_and_a_preset_writes_recurrence(cx: &mut TestAppContext) {
    let (h, _, seen) = mount(cx, snap(vec![], vec![]));
    assert!(
        label(cx, h, "repeat-preset-daily").is_none(),
        "closed at first"
    );
    act(cx, h, |w, cx| w.click("detail-repeat", cx));
    assert!(
        label(cx, h, "repeat-preset-daily").is_some(),
        "the editor opened"
    );
    act(cx, h, |w, cx| w.click("repeat-preset-daily", cx));
    let last = seen.borrow().last().cloned();
    match last {
        Some(TaskEdit::SetRepeat { id, rule }) => {
            assert_eq!(id, "t1");
            let rule = rule.expect("a rule");
            assert!(
                rule.to_string().contains("FREQ=DAILY"),
                "the recurrence written: {rule}"
            );
        }
        other => panic!("expected a recurrence write, got {other:?}"),
    }
}

#[gpui::test]
fn moving_one_occurrence_asks_this_one_or_all(cx: &mut TestAppContext) {
    let (h, detail, seen) = mount(cx, snap(vec![], vec![]));
    detail.update(cx, |d, cx| d.ask_move("2026-10-20".into(), cx));
    render(cx, h);
    assert!(label(cx, h, "repeat-move-this").is_some());
    assert!(label(cx, h, "repeat-move-series").is_some());
    act(cx, h, |w, cx| w.click("repeat-move-this", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TaskEdit::MoveOccurrence {
            id: "t1".into(),
            due_on: "2026-10-20".into()
        })
    );
    detail.update(cx, |d, cx| d.ask_move("2026-10-21".into(), cx));
    render(cx, h);
    act(cx, h, |w, cx| w.click("repeat-move-series", cx));
    let last = seen.borrow().last().cloned();
    match last {
        Some(TaskEdit::Patch { id, change }) => {
            assert_eq!(id, "t1");
            assert_eq!(change.due_on, Some(Some("2026-10-21".into())));
            assert!(change.recurrence.is_none(), "the rule stays");
        }
        other => panic!("the series moves the task's date, got {other:?}"),
    }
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
    let (h, _, seen) = mount(cx, snap(vec![], waiting));
    assert!(label(cx, h, "relations-waiting-w1")
        .unwrap_or_default()
        .contains("Legal review"));
    act(cx, h, |w, cx| w.click("relations-waiting-add", cx));
    act(cx, h, |w, cx| w.click("relations-waiting-input", cx));
    act(cx, h, |w, cx| w.input("Client sign-off", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TaskEdit::AddWaiting {
            id: "t1".into(),
            label: "Client sign-off".into()
        })
    );
    act(cx, h, |w, cx| w.click("relations-waiting-w1-remove", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TaskEdit::RemoveWaiting {
            entry_id: "w1".into()
        })
    );
}

#[gpui::test]
fn a_blocker_that_makes_a_cycle_is_refused_before_a_write(cx: &mut TestAppContext) {
    // t1 already blocks t2: t2 can't block t1.
    let (h, _, seen) = mount(cx, snap(vec![relation("t1", "t2")], vec![]));
    act(cx, h, |w, cx| w.click("relations-blocker-add", cx));
    act(cx, h, |w, cx| w.click("relations-blocker-pick-t2", cx));
    assert!(seen.borrow().is_empty(), "{:?}", seen.borrow());
    let error = label(cx, h, "relations-error").unwrap_or_default();
    assert!(error.contains("cycle"), "{error}");
    // A blocker that makes no cycle is asked for.
    act(cx, h, |w, cx| w.click("relations-blocker-add", cx));
    act(cx, h, |w, cx| w.click("relations-blocker-pick-t3", cx));
    assert_eq!(
        seen.borrow().last().cloned(),
        Some(TaskEdit::AddBlocker {
            id: "t1".into(),
            blocker_id: "t3".into()
        })
    );
}

#[gpui::test]
fn a_drop_on_the_pane_links_once(cx: &mut TestAppContext) {
    let (h, detail, seen) = mount(cx, snap(vec![], vec![]));
    detail.update(cx, |d, cx| d.drop_task("t2".into(), cx));
    detail.update(cx, |d, cx| d.drop_task("t2".into(), cx));
    detail.update(cx, |d, cx| d.drop_task("t1".into(), cx));
    render(cx, h);
    let links: Vec<TaskEdit> = seen
        .borrow()
        .iter()
        .filter(|e| matches!(e, TaskEdit::Link { .. }))
        .cloned()
        .collect();
    assert_eq!(
        links,
        vec![TaskEdit::Link {
            id: "t1".into(),
            other_id: "t2".into()
        }]
    );
}

// ── The ops, with the web app's rpc names and p_* arguments ───────────────────

async fn server(fake: &Fake) -> ClientServer {
    let keychain = Arc::new(MemoryStore::default());
    keychain
        .save(&AuthSession {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "k",
        keychain,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    ClientServer {
        client: Client::new(&fake.url, "k", auth),
        user_id: "u1".into(),
        tz: TimeZone::UTC,
    }
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("the op was called").body).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_waiting_ops_go_out_as_the_web_apps() {
    let fake = Fake::start().await;
    let row = r#"[{"id":"w9","workspace_id":"w","task_id":"t1","kind":"text","ref":null,"label":"Client sign-off","since":"2026-10-14T10:00:00Z","created_by":"u1","updated_at":"2026-10-14T10:00:00Z"}]"#;
    fake.answer("/rest/v1/rpc/tasks_op_waiting_add", 200, row);
    fake.answer("/rest/v1/rpc/tasks_op_waiting_remove", 200, "[]");
    let s = server(&fake).await;
    let row = s
        .detail_op(
            "w",
            DetailOp::WaitingAdd {
                task_id: "t1".into(),
                id: "w9".into(),
                label: "Client sign-off".into(),
            },
        )
        .await
        .unwrap();
    assert_eq!(row.as_array().map(Vec::len), Some(1));
    assert_eq!(
        body(&fake, "/rest/v1/rpc/tasks_op_waiting_add"),
        json!({"p_workspace_id": "w", "p_task_id": "t1",
               "p_entry": {"id": "w9", "kind": "text", "label": "Client sign-off"}})
    );
    s.detail_op(
        "w",
        DetailOp::WaitingRemove {
            entry_id: "w9".into(),
        },
    )
    .await
    .unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/tasks_op_waiting_remove"),
        json!({"p_workspace_id": "w", "p_entry_id": "w9"})
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn moving_one_occurrence_goes_out_as_the_web_apps() {
    let fake = Fake::start().await;
    let row = json!({
        "id": "t1", "workspace_id": "w", "number": null, "owner_id": "u1", "assignee_id": "u1",
        "creator_unknown": false, "bucket_id": "inbox", "parent_id": null, "title": "Task t1",
        "description": "", "due_date": null, "due_on": "2026-10-20", "due_time": null,
        "scheduled_at": null, "duration_minutes": null, "time_spent_seconds": 0,
        "recurrence": null, "energy_level": null, "priority": null, "status": "todo",
        "status_id": null, "status_category": "todo", "completed_at": null,
        "completed_by": null, "committed_for": null, "commit_order": null,
        "reschedule_count": 0, "position": "t1", "created_at": "2026-10-01T00:00:00Z",
        "updated_at": "2026-10-14T10:00:00Z", "deleted_at": null,
    });
    fake.answer(
        "/rest/v1/rpc/tasks_op_move_occurrence",
        200,
        &row.to_string(),
    );
    let s = server(&fake).await;
    let back = s
        .detail_op(
            "w",
            DetailOp::MoveOccurrence {
                task_id: "t1".into(),
                due_on: "2026-10-20".into(),
            },
        )
        .await
        .unwrap();
    assert_eq!(back["due_on"], "2026-10-20");
    assert_eq!(
        body(&fake, "/rest/v1/rpc/tasks_op_move_occurrence"),
        json!({"p_workspace_id": "w", "p_task_id": "t1", "p_due_on": "2026-10-20", "p_starts_at": null})
    );
}
