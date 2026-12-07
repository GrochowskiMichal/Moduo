//! NT-56 (AC16 its part; validator NT-41 B2): time is reachable in the app. The detail pane's
//! Tracked row opens your entries (add, edit, remove, each with the web app's op and an Undo), and
//! the view header opens the time report sheet for a project. React: `task-time-entries.tsx`
//! (inside the Time field), `time-report-sheet.tsx` (a project's "Time report").
//!
//! The traps: entries and the report are read on demand, never kept in the store; the views
//! report intents and the app runs the time commands (`tasks_time::run_intent`).

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_app::tasks_frame::{CenterPane, RailPane, TasksFrame};
use moduo_app::tasks_places::DetailHost;
use moduo_app::tasks_time::run_intent;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::rows::{TaskTimeEntryRow, TimeReportRow};
use moduo_contracts::vocab::TaskStatus;
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_commands::{ClientServer, CommandContext, Notifier, TaskCommands, Toast, Undo};
use moduo_tasks_store::store::{Snapshot, Store, StoreOptions, Timing};
use moduo_tasks_ui::time_view::TimeIntent;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use moduo_ui::Root;
use serde_json::{json, Value};

// ── Fixtures ─────────────────────────────────────────────────────────────────

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt56-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bucket(id: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u1".into(),
        name: if system {
            "Inbox".into()
        } else {
            "Website".into()
        },
        is_system: system,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn task(id: &str, tracked: i64) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: id.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        time_spent_seconds: tracked,
        ..Task::default()
    }
}

fn snap() -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![task("t0", 0), task("t1", 1800)]),
        buckets: Arc::new(vec![bucket("inbox-1", true), bucket("p1", false)]),
        ..Snapshot::default()
    })
}

fn entry(id: &str, seconds: f64) -> TaskTimeEntryRow {
    serde_json::from_value(json!({
        "id": id, "task_id": "t1", "kind": "manual", "seconds": seconds,
        "entry_on": "2026-10-13", "note": "Call", "reason": null,
        "created_at": "2026-10-13T10:00:00Z"
    }))
    .unwrap()
}

/// A row of React's `time-report.test.ts` (`row(over)`).
fn report_row(over: Value) -> TimeReportRow {
    let mut row = json!({
        "entry_id": format!("r-{}", over), "task_id": "t1", "task_title": "Design the logo",
        "project_id": "p1", "project_name": "Acme", "project_is_inbox": false, "user_id": "u1",
        "is_mine": true, "entry_day": "2026-10-06", "seconds": 3600, "kind": "manual",
        "reason": null, "note": null,
    });
    if let (Some(row), Value::Object(over)) = (row.as_object_mut(), over) {
        row.extend(over);
    }
    serde_json::from_value(row).unwrap()
}

// ── The app's rail, centre and right pane in a window ────────────────────────

struct Host {
    frame: Entity<TasksFrame>,
    rail: Entity<RailPane>,
    center: Entity<CenterPane>,
    detail: Entity<DetailHost>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .w(px(1600.))
            .h(px(1200.))
            .flex()
            .child(div().w(px(300.)).h_full().child(self.rail.clone()))
            .child(div().w(px(800.)).h_full().child(self.center.clone()))
            .child(div().w(px(500.)).h_full().child(self.detail.clone()))
    }
}

type Seen = Rc<RefCell<Vec<TimeIntent>>>;

fn mount(cx: &mut TestAppContext, name: &str) -> (AnyWindowHandle, Entity<TasksFrame>, Seen) {
    cx.update(moduo_ui::init);
    let dir = folder(name);
    let slot: Rc<RefCell<Option<Entity<Host>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        let (f1, f2, f3) = (frame.clone(), frame.clone(), frame.clone());
        let host = cx.new(|cx| Host {
            frame,
            rail: cx.new(|cx| RailPane::new(f1, cx)),
            center: cx.new(|cx| CenterPane::new(f2, cx)),
            detail: cx.new(|cx| DetailHost::new(f3, cx)),
        });
        *s.borrow_mut() = Some(host.clone());
        Root::new(host, window, cx)
    });
    let host = slot.borrow().clone().unwrap();
    let frame = cx.update(|cx| host.read(cx).frame.clone());
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, _| w.activate_window()).unwrap();
    let seen: Seen = Rc::default();
    let k = seen.clone();
    frame.update(cx, |f, cx| {
        f.time().update(cx, |t, _| {
            t.on_intent(move |i| k.borrow_mut().push(i.clone()))
        });
        f.set_snapshot(snap(), cx);
        f.pick("p1", cx);
    });
    cx.run_until_parked();
    (h, frame, seen)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(h, |_, w, cx| {
        f(w, cx);
        w.render_frame(cx);
    })
    .unwrap();
    cx.run_until_parked();
}

fn click(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) {
    let id = gpui::SharedString::from(id.to_string());
    act(cx, h, move |w, cx| w.click(id, cx));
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

fn last(seen: &Seen) -> Option<TimeIntent> {
    seen.borrow().last().cloned()
}

// ── Entries from the detail pane ─────────────────────────────────────────────

#[gpui::test]
fn add_edit_remove_an_entry_with_undo(cx: &mut TestAppContext) {
    let (h, frame, seen) = mount(cx, "entries");
    frame.update(cx, |f, cx| f.select(Some("t1".into()), cx));
    act(cx, h, |_, _| {});
    let tracked = label(cx, h, "detail-time").expect("the Tracked row shows");
    assert!(tracked.contains("30m"), "{tracked}");
    assert!(label(cx, h, "time-start").is_none(), "closed at first");
    click(cx, h, "detail-time");
    assert!(label(cx, h, "time-start").is_some(), "the entries opened");

    let time = cx.update(|cx| frame.read(cx).time().clone());
    time.update(cx, |t, cx| t.set_entries(vec![entry("e1", 1800.)], cx));
    act(cx, h, |_, _| {});
    assert!(
        label(cx, h, "time-entry-e1").is_some(),
        "your entry is listed"
    );

    click(cx, h, "time-add");
    act(cx, h, |w, cx| w.input("1h 30m", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    let Some(TimeIntent::Add {
        task_id, seconds, ..
    }) = last(&seen)
    else {
        panic!("Add time, got {:?}", last(&seen))
    };
    assert_eq!((task_id.as_str(), seconds), ("t1", 5400));

    click(cx, h, "time-entry-e1-edit");
    act(cx, h, |w, cx| w.press("cmd-a", cx));
    act(cx, h, |w, cx| w.input("45m", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        last(&seen),
        Some(TimeIntent::Edit {
            task_id: "t1".into(),
            entry_id: "e1".into(),
            seconds: 2700,
            was: 1800
        }),
        "the edit carries what its Undo puts back"
    );
    click(cx, h, "time-entry-e1-remove");
    assert_eq!(
        last(&seen),
        Some(TimeIntent::Remove {
            task_id: "t1".into(),
            entry_id: "e1".into(),
            seconds: 1800
        })
    );
}

/// What the commands raised.
#[derive(Default)]
struct Said {
    undos: RefCell<Vec<(String, Option<Undo>)>>,
}

impl Notifier for Said {
    fn toast(&self, _: Toast) {}

    fn undo_toast(&self, label: &str, undo: Undo) {
        self.undos.borrow_mut().push((label.into(), Some(undo)));
    }
}

impl Said {
    fn take(&self, i: usize) -> (String, Undo) {
        let mut all = self.undos.borrow_mut();
        let (label, undo) = &mut all[i];
        (label.clone(), undo.take().expect("an Undo not yet taken"))
    }
}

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

const TRACK: &str = "/rest/v1/rpc/tasks_op_track_time";

fn sent(fake: &Fake) -> Value {
    serde_json::from_str(&fake.last(TRACK).expect("the op was called").body).unwrap()
}

/// The fields of a `tasks_op_track_time` call a check names (its key is new each time).
fn fields(body: &Value, keys: &[&str]) -> Value {
    Value::Object(
        keys.iter()
            .map(|k| (k.to_string(), body.get(*k).cloned().unwrap_or(Value::Null)))
            .collect(),
    )
}

#[tokio::test(flavor = "multi_thread")]
async fn the_entry_ops_and_their_undo_go_out_as_the_web_apps() {
    let fake = Fake::start().await;
    fake.answer(
        TRACK,
        200,
        r#"{"status":"saved","task_id":"t1","entry_id":"e9","total_seconds":5400,"my_seconds":5400,"my_waiting_seconds":0}"#,
    );
    let server = server(&fake).await;
    tokio::task::LocalSet::new()
        .run_until(async move {
            let store = Store::shared(
                server.client.clone(),
                "u1",
                "w1",
                StoreOptions {
                    copies: None,
                    timing: Timing::default(),
                    tz: TimeZone::UTC,
                    clock: None,
                },
            );
            let _hold = store.acquire();
            let said = Rc::new(Said::default());
            let c = TaskCommands::new(CommandContext {
                store,
                server: Rc::new(server),
                user_id: "u1".into(),
                workspace_id: "w1".into(),
                can_edit: true,
                notifier: said.clone(),
                tz: TimeZone::UTC,
            });
            let e1 = entry("e1", 1800.);
            let keys = ["p_workspace_id", "p_task_id", "p_action", "p_seconds", "p_entry_id"];

            let add = TimeIntent::Add {
                task_id: "t1".into(),
                seconds: 5400,
                day: "2026-10-14".into(),
                note: Some("Kickoff".into()),
            };
            assert!(run_intent(&c, add, &[]).await);
            let body = sent(&fake);
            assert_eq!(
                fields(&body, &["p_action", "p_seconds", "p_on", "p_note"]),
                json!({"p_action": "add", "p_seconds": 5400, "p_on": "2026-10-14", "p_note": "Kickoff"})
            );

            let edit = TimeIntent::Edit {
                task_id: "t1".into(),
                entry_id: "e1".into(),
                seconds: 2700,
                was: 1800,
            };
            assert!(run_intent(&c, edit, std::slice::from_ref(&e1)).await);
            assert_eq!(
                fields(&sent(&fake), &keys),
                json!({"p_workspace_id": "w1", "p_task_id": "t1", "p_action": "edit",
                       "p_seconds": 2700, "p_entry_id": "e1"})
            );
            let (_, undo) = said.take(0);
            undo().await;
            assert_eq!(
                fields(&sent(&fake), &keys),
                json!({"p_workspace_id": "w1", "p_task_id": "t1", "p_action": "edit",
                       "p_seconds": 1800, "p_entry_id": "e1"}),
                "the edit's Undo puts the length back"
            );

            let remove = TimeIntent::Remove {
                task_id: "t1".into(),
                entry_id: "e1".into(),
                seconds: 1800,
            };
            assert!(run_intent(&c, remove, std::slice::from_ref(&e1)).await);
            assert_eq!(
                fields(&sent(&fake), &keys),
                json!({"p_workspace_id": "w1", "p_task_id": "t1", "p_action": "remove",
                       "p_seconds": null, "p_entry_id": "e1"})
            );
            let (label, undo) = said.take(1);
            assert_eq!(label, "Removed 30m");
            undo().await;
            assert_eq!(
                fields(&sent(&fake), &["p_action", "p_seconds", "p_on", "p_note"]),
                json!({"p_action": "add", "p_seconds": 1800, "p_on": "2026-10-13", "p_note": "Call"}),
                "Undo logs the same time back, on the same day"
            );
        })
        .await;
}

// ── The report ───────────────────────────────────────────────────────────────

#[gpui::test]
fn report_totals_match_the_react_fixture(cx: &mut TestAppContext) {
    let (h, frame, _) = mount(cx, "report");
    assert!(
        label(cx, h, "time-report-total").is_none(),
        "closed at first"
    );
    click(cx, h, "view-export-btn");
    click(cx, h, "view-time-report");
    assert!(
        label(cx, h, "time-report-total").is_some(),
        "Time report opens the sheet"
    );
    let time = cx.update(|cx| frame.read(cx).time().clone());

    // "sums by task, nets a give-back out, never shows a line below zero": 4800 s.
    let rows = vec![
        report_row(json!({"seconds": 3600, "note": "Sketches"})),
        report_row(json!({"seconds": 1800, "entry_day": "2026-10-07", "note": "Sketches"})),
        report_row(json!({"seconds": -600, "kind": "adjustment", "reason": "give_back"})),
        report_row(json!({"task_id": "t2", "task_title": "Brief", "seconds": -60})),
    ];
    time.update(cx, |t, cx| t.set_report(rows, cx));
    act(cx, h, |_, _| {});
    assert_eq!(label(cx, h, "time-report-total").as_deref(), Some("1h 20m"));

    // "rounds each line up to the quarter hour when asked; the total is their sum": 2700 s.
    let rows = vec![
        report_row(json!({"seconds": 600})),
        report_row(json!({"task_id": "t2", "task_title": "Brief", "seconds": 1000})),
    ];
    time.update(cx, |t, cx| t.set_report(rows, cx));
    click(cx, h, "time-report-round");
    assert_eq!(label(cx, h, "time-report-total").as_deref(), Some("45m"));
}

// ── NV-17: the report is React's 672 px sheet, not a dialog ─────────────────

#[gpui::test]
fn the_report_opens_as_reacts_wide_sheet_on_the_right(cx: &mut TestAppContext) {
    let (h, _, _) = mount(cx, "report-sheet");
    click(cx, h, "view-export-btn");
    click(cx, h, "view-time-report");
    let (b, v) = cx
        .update_window(h, |_, w, cx| {
            w.render_frame(cx);
            (w.find("time-report-sheet").bounds(), w.viewport_size())
        })
        .unwrap();
    assert!(
        (f32::from(b.size.width) - 672.).abs() <= 0.5,
        "672 px wide: {b:?}"
    );
    assert!(
        f32::from(b.right() - v.width).abs() <= 1.0,
        "against the right edge: {b:?}"
    );
    assert!(
        f32::from(b.top()).abs() <= 1.0,
        "full height from the top: {b:?}"
    );
}
