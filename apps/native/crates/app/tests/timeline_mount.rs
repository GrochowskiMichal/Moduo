//! NT-53 (AC15, AC13, AC8 their parts): the view switch offers Timeline and the centre shows it; the
//! 22 timeline actions bind in the Timeline scope of the registry; every key group works in the app;
//! drags, resizes, no-date drops and the date keys become Tasks commands with one Undo each.
//!
//! The traps: t and d are List keys too (bound only in the Timeline context, the narrowest wins);
//! a drag is one change (one bulk write, one Undo), never a write per task; a section's dates go out
//! as the web app's `sections_op_update` patch.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_app::hotkeys::{self, Scope, BINDINGS};
use moduo_app::tasks_frame::{CenterPane, TasksFrame};
use moduo_app::tasks_timeline::{command_of, TimelineCommand};
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_contracts::model::{Bucket, Section, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_commands::{ClientServer, CommandServer};
use moduo_tasks_core::timeline::drag::SpanEdge;
use moduo_tasks_core::timeline::{DaySpan, TimelineZoom};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::timeline_keys::timeline_bindings;
use moduo_tasks_ui::timeline_view::{SpanTarget, TimelineIntent, TimelineView};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use serde_json::{json, Value};

// ── Fixtures ─────────────────────────────────────────────────────────────────

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt53-{name}-{}", std::process::id()));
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

fn section() -> Section {
    Section {
        id: "s1".into(),
        workspace_id: "w1".into(),
        project_id: "p1".into(),
        name: "Launch".into(),
        position: 1.0,
        starts_on: Some("2026-10-05".into()),
        ends_on: Some("2026-10-09".into()),
        created_at: String::new(),
        updated_at: String::new(),
    }
}

fn task(id: &str, position: &str, due: Option<&str>) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: "p1".into(),
        title: format!("Task {id}"),
        position: position.into(),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        due_on: due.map(str::to_string),
        due_date: due.map(|d| format!("{d}T00:00:00Z")),
        ..Task::default()
    }
}

/// Two late tasks (2020) and two ahead (2030): every key has rows to act on, whatever today is.
fn tasks() -> Vec<Task> {
    vec![
        task("t0", "a", Some("2020-01-06")),
        task("t1", "b", Some("2020-01-08")),
        task("t2", "c", Some("2030-01-10")),
        task("t3", "d", Some("2030-01-20")),
    ]
}

fn snap() -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks()),
        buckets: Arc::new(vec![bucket("inbox-1", true), bucket("p1", false)]),
        sections: Arc::new(vec![section()]),
        ..Snapshot::default()
    })
}

fn now() -> jiff::ZonedDateTime {
    date(2026, 10, 14)
        .at(10, 0, 0, 0)
        .to_zoned_datetime(TimeZone::UTC)
        .unwrap()
}

// ── The app's centre in a window ─────────────────────────────────────────────

struct Host {
    frame: Entity<TasksFrame>,
    center: Entity<CenterPane>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w(px(1400.)).h(px(800.)).child(self.center.clone())
    }
}

fn mount(cx: &mut TestAppContext, dir: PathBuf) -> (AnyWindowHandle, Entity<TasksFrame>) {
    cx.update(moduo_ui::init);
    cx.update(hotkeys::init);
    let window = cx.add_window(move |_, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        let f = frame.clone();
        let center = cx.new(|cx| CenterPane::new(f, cx));
        Host { frame, center }
    });
    let host = window.root(cx).unwrap();
    let frame = cx.update(|cx| host.read(cx).frame.clone());
    window.update(cx, |_, w, _| w.activate_window()).unwrap();
    frame.update(cx, |f, cx| {
        f.set_snapshot(snap(), cx);
        f.pick("p1", cx);
    });
    cx.run_until_parked();
    (window.into(), frame)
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

fn shown(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> bool {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id).is_some()
    })
    .unwrap()
}

/// Mounted on Timeline, focused, its intents recorded instead of run.
type Mounted = (
    AnyWindowHandle,
    Entity<TasksFrame>,
    Entity<TimelineView>,
    Rc<RefCell<Vec<TimelineIntent>>>,
);

fn on_timeline(cx: &mut TestAppContext, name: &str) -> Mounted {
    let (h, frame) = mount(cx, folder(name));
    act(cx, h, |w, cx| w.click("view-timeline", cx));
    let view = cx.update(|cx| frame.read(cx).timeline().clone());
    let seen: Rc<RefCell<Vec<TimelineIntent>>> = Rc::default();
    let s = seen.clone();
    view.update(cx, |v, _| {
        v.on_intent(move |i, _, _| s.borrow_mut().push(i))
    });
    let v = view.clone();
    act(cx, h, move |w, cx| v.update(cx, |v, cx| v.focus(w, cx)));
    (h, frame, view, seen)
}

fn task_keys(cx: &mut TestAppContext, v: &Entity<TimelineView>) -> Vec<String> {
    cx.update(|cx| {
        v.read(cx)
            .rows()
            .iter()
            .filter(|r| r.task_id.is_some())
            .map(|r| r.key.clone())
            .collect()
    })
}

fn put_cursor(cx: &mut TestAppContext, h: AnyWindowHandle, key: &str) {
    act(cx, h, |w, cx| w.click(format!("timeline-row-{key}"), cx));
}

fn cursor(cx: &mut TestAppContext, v: &Entity<TimelineView>) -> Option<String> {
    cx.update(|cx| v.read(cx).cursor().map(str::to_string))
}

// ── The switch ───────────────────────────────────────────────────────────────

#[gpui::test]
fn the_switch_shows_timeline_and_remembers_it_per_place(cx: &mut TestAppContext) {
    let dir = folder("switch");
    let (h, frame) = mount(cx, dir.clone());
    assert!(!shown(cx, h, "timeline"), "the List first");
    act(cx, h, |w, cx| w.click("view-timeline", cx));
    assert!(shown(cx, h, "timeline"), "Timeline in the centre");
    assert!(shown(cx, h, "view-list"), "the switch stays in reach");

    // Another place keeps its own layout; coming back finds Timeline again.
    frame.update(cx, |f, cx| f.pick("inbox", cx));
    act(cx, h, |_, _| {});
    assert!(!shown(cx, h, "timeline"), "the Inbox is still a List");
    frame.update(cx, |f, cx| f.pick("p1", cx));
    act(cx, h, |_, _| {});
    assert!(shown(cx, h, "timeline"), "p1 remembered Timeline");

    // A new session on this device: still Timeline for p1.
    let (h2, _) = mount(cx, dir);
    assert!(shown(cx, h2, "timeline"), "kept across sessions");

    // And back to the List from the Timeline's own switch.
    act(cx, h, |w, cx| w.click("view-list", cx));
    assert!(!shown(cx, h, "timeline"));
}

// ── One test per key group, through the app's registry ───────────────────────

#[gpui::test]
fn move_keys_walk_the_rows_and_the_cursor_may_be_none(cx: &mut TestAppContext) {
    let (h, frame, v, _) = on_timeline(cx, "move");
    assert_eq!(cursor(cx, &v), None, "nothing selected on open");
    press(cx, h, "j");
    let first = cursor(cx, &v).expect("j lands on the first row");
    press(cx, h, "down");
    let second = cursor(cx, &v).expect("down moves on");
    assert_ne!(first, second);
    press(cx, h, "k");
    assert_eq!(cursor(cx, &v), Some(first));
    press(cx, h, "escape");
    assert_eq!(cursor(cx, &v), None, "Esc keeps nothing selected");
    // The frame's backstop never forces a task on the Timeline.
    act(cx, h, |_, _| {});
    assert_eq!(cursor(cx, &v), None);
    let _ = frame;
}

#[gpui::test]
fn fold_keys_fold_and_open_a_row(cx: &mut TestAppContext) {
    let (h, _, v, _) = on_timeline(cx, "fold");
    let key = cx.update(|cx| {
        v.read(cx)
            .rows()
            .iter()
            .find(|r| r.foldable && !r.folded)
            .map(|r| r.key.clone())
            .expect("a foldable row")
    });
    put_cursor(cx, h, &key);
    let before = cx.update(|cx| v.read(cx).rows().len());
    press(cx, h, "left");
    let folded = cx.update(|cx| v.read(cx).rows().iter().any(|r| r.key == key && r.folded));
    assert!(folded, "left folds");
    press(cx, h, "right");
    assert_eq!(
        cx.update(|cx| v.read(cx).rows().len()),
        before,
        "right opens"
    );
}

#[gpui::test]
fn zoom_keys_step_the_zoom(cx: &mut TestAppContext) {
    let (h, _, v, _) = on_timeline(cx, "zoom");
    let start = cx.update(|cx| v.read(cx).zoom());
    press(cx, h, "=");
    let zin = cx.update(|cx| v.read(cx).zoom());
    assert_ne!(zin, start, "= zooms in");
    press(cx, h, "-");
    assert_eq!(cx.update(|cx| v.read(cx).zoom()), start, "- zooms out");
}

#[gpui::test]
fn t_brings_today_back(cx: &mut TestAppContext) {
    let (h, _, v, _) = on_timeline(cx, "today");
    act(cx, h, |_, _| {});
    let today = cx.update(|cx| v.read(cx).scroll_left());
    v.update(cx, |v, cx| v.set_scroll_left(0.0, cx));
    press(cx, h, "t");
    let back = cx.update(|cx| v.read(cx).scroll_left());
    assert!((back - today).abs() < 1.0, "{back} vs {today}");
}

#[gpui::test]
fn d_opens_the_date_picker(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, folder("date"));
    act(cx, h, |w, cx| w.click("view-timeline", cx));
    let v = cx.update(|cx| frame.read(cx).timeline().clone());
    let vv = v.clone();
    act(cx, h, move |w, cx| vv.update(cx, |v, cx| v.focus(w, cx)));
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[2]);
    press(cx, h, "d");
    assert_eq!(
        cx.update(|cx| v.read(cx).date_picker().map(<[String]>::to_vec)),
        Some(vec!["t2".to_string()]),
        "the picker opens for the cursor's task, not the List's due key"
    );
    assert!(shown(cx, h, "due-tomorrow"), "the List's due choices");
}

#[gpui::test]
fn shift_d_clears_the_date(cx: &mut TestAppContext) {
    let (h, _, v, seen) = on_timeline(cx, "clear");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[0]);
    press(cx, h, "shift-d");
    let intents = seen.borrow().clone();
    assert_eq!(intents, vec![TimelineIntent::ClearDate(vec!["t0".into()])]);
    match command_of(&intents[0], &snap(), &now()) {
        TimelineCommand::Tasks { writes, label } => {
            assert_eq!(writes.len(), 1);
            assert_eq!(writes[0].task_id, "t0");
            assert_eq!(writes[0].due_date, Some(None));
            assert!(!label.is_empty());
        }
        other => panic!("a bulk write, got {other:?}"),
    }
}

#[gpui::test]
fn shift_t_fits_every_dated_task(cx: &mut TestAppContext) {
    let (h, _, v, _) = on_timeline(cx, "fit");
    v.update(cx, |v, cx| v.set_zoom(TimelineZoom::Week, cx));
    press(cx, h, "shift-t");
    // Ten years of tasks only fit the widest zoom.
    assert_eq!(cx.update(|cx| v.read(cx).zoom()), TimelineZoom::Year);
}

#[gpui::test]
fn shift_l_selects_the_late_tasks(cx: &mut TestAppContext) {
    let (h, _, v, _) = on_timeline(cx, "late");
    press(cx, h, "shift-l");
    let mut sel = cx.update(|cx| v.read(cx).selected());
    sel.sort();
    assert_eq!(sel, vec!["t0".to_string(), "t1".to_string()]);
}

#[gpui::test]
fn alt_arrows_shift_by_a_day_and_a_week(cx: &mut TestAppContext) {
    let (h, _, v, seen) = on_timeline(cx, "shift");
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[2]);
    press(cx, h, "alt-left");
    press(cx, h, "alt-right");
    press(cx, h, "alt-shift-left");
    press(cx, h, "alt-shift-right");
    let shift = |days| TimelineIntent::Shift {
        task_ids: vec!["t2".into()],
        days,
    };
    assert_eq!(
        seen.borrow().clone(),
        vec![shift(-1), shift(1), shift(-7), shift(7)]
    );
    match command_of(&shift(1), &snap(), &now()) {
        TimelineCommand::Tasks { writes, .. } => {
            assert_eq!(writes.len(), 1);
            assert!(writes[0]
                .due_date
                .clone()
                .flatten()
                .is_some_and(|d| d.starts_with("2030-01-11")));
        }
        other => panic!("a bulk write, got {other:?}"),
    }
}

#[gpui::test]
fn cmd_a_selects_every_task(cx: &mut TestAppContext) {
    let (h, _, v, _) = on_timeline(cx, "all");
    press(cx, h, "cmd-a");
    assert_eq!(cx.update(|cx| v.read(cx).selected()).len(), 4);
}

#[gpui::test]
fn shift_arrows_extend_the_selection(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, folder("extend"));
    act(cx, h, |w, cx| w.click("view-timeline", cx));
    let v = cx.update(|cx| frame.read(cx).timeline().clone());
    let vv = v.clone();
    act(cx, h, move |w, cx| vv.update(cx, |v, cx| v.focus(w, cx)));
    let keys = task_keys(cx, &v);
    put_cursor(cx, h, &keys[0]);
    press(cx, h, "shift-down");
    let mut sel = cx.update(|cx| v.read(cx).selected());
    sel.sort();
    assert_eq!(sel, vec!["t0".to_string(), "t1".to_string()]);
}

// ── The registry ─────────────────────────────────────────────────────────────

#[test]
fn the_registry_binds_every_timeline_action_once() {
    // ⌃A is ⌘A off macOS: the registry writes it once, as cmd.
    let names = |bs: Vec<gpui::KeyBinding>| -> HashMap<String, HashSet<String>> {
        let mut out: HashMap<String, HashSet<String>> = HashMap::new();
        for b in bs {
            if b.keystrokes().iter().any(|k| k.modifiers().control) {
                continue;
            }
            let keys = format!("{:?}", b.keystrokes());
            out.entry(b.action().name().to_string())
                .or_default()
                .insert(keys);
        }
        out
    };
    let ui = names(timeline_bindings());
    assert_eq!(ui.len(), 22, "the 22 timeline actions");
    let timeline: Vec<_> = BINDINGS
        .iter()
        .filter(|b| b.scope == Scope::Timeline)
        .collect();
    assert_eq!(timeline.len(), 22, "one registry entry per action");
    let app = names(timeline.iter().flat_map(|b| b.key_bindings()).collect());
    assert_eq!(app.len(), 22, "no action registered twice");
    for (action, keys) in &ui {
        let mine = app
            .get(action)
            .unwrap_or_else(|| panic!("{action} unbound"));
        assert_eq!(mine, keys, "{action}");
    }
    assert_eq!(
        Scope::Timeline.context(),
        moduo_tasks_ui::keys::TIMELINE_CONTEXT
    );
}

// ── The writes ───────────────────────────────────────────────────────────────

#[test]
fn a_drag_writes_once_with_undo() {
    // A point dragged from one day to another: one bulk write (one Undo), the due day moved.
    let drag = TimelineIntent::Move {
        task_id: "t2".into(),
        from: "2030-01-10".into(),
        to: "2030-01-13".into(),
    };
    match command_of(&drag, &snap(), &now()) {
        TimelineCommand::Tasks { writes, label } => {
            assert_eq!(writes.len(), 1, "one write");
            assert!(writes[0]
                .due_date
                .clone()
                .flatten()
                .is_some_and(|d| d.starts_with("2030-01-13")));
            assert!(label.starts_with("Moved"), "{label}");
        }
        other => panic!("a bulk write, got {other:?}"),
    }
    // Several selected tasks dragged together: still one write, one Undo.
    let many = TimelineIntent::Shift {
        task_ids: vec!["t2".into(), "t3".into()],
        days: 2,
    };
    match command_of(&many, &snap(), &now()) {
        TimelineCommand::Tasks { writes, .. } => assert_eq!(writes.len(), 2),
        other => panic!("one bulk write, got {other:?}"),
    }
    // A no-date task dropped on a day: due that day.
    let mut s = (*snap()).clone();
    let mut list = (*s.tasks).clone();
    list.push(task("t9", "e", None));
    s.tasks = Arc::new(list);
    let drop = TimelineIntent::DropUndated {
        task_id: "t9".into(),
        day: "2026-10-20".into(),
    };
    match command_of(&drop, &s, &now()) {
        TimelineCommand::Tasks { writes, label } => {
            assert_eq!(writes.len(), 1);
            assert!(label.starts_with("Due"), "{label}");
        }
        other => panic!("a bulk write, got {other:?}"),
    }
}

#[test]
fn a_resize_writes_the_section_or_project_dates() {
    let span = |a, b| DaySpan { start: a, end: b };
    let from = span(0, 4);
    let to = span(0, 6);
    let resize = TimelineIntent::Resize {
        target: SpanTarget::Section("s1".into()),
        edge: SpanEdge::End,
        from,
        to,
    };
    match command_of(&resize, &snap(), &now()) {
        TimelineCommand::Section {
            id,
            starts_on,
            ends_on,
            label,
        } => {
            assert_eq!(id, "s1");
            assert!(starts_on.is_some() && ends_on.is_some());
            assert!(label.starts_with("Launch"), "{label}");
        }
        other => panic!("section dates, got {other:?}"),
    }
    let project = TimelineIntent::Resize {
        target: SpanTarget::Project("p1".into()),
        edge: SpanEdge::Start,
        from,
        to,
    };
    assert!(matches!(
        command_of(&project, &snap(), &now()),
        TimelineCommand::Project { .. }
    ));
}

#[test]
fn open_and_extend_are_the_views() {
    assert_eq!(
        command_of(&TimelineIntent::Open("t1".into()), &snap(), &now()),
        TimelineCommand::Open("t1".into())
    );
    assert_eq!(
        command_of(&TimelineIntent::Date(vec!["t1".into()]), &snap(), &now()),
        TimelineCommand::PickDate(vec!["t1".into()])
    );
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

#[tokio::test(flavor = "multi_thread")]
async fn section_dates_go_out_as_the_web_apps() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/rpc/sections_op_update", 200, "[]");
    let s = server(&fake).await;
    s.set_section_dates("w", "s1", Some("2026-10-05"), Some("2026-10-11"))
        .await
        .unwrap();
    let body: Value = serde_json::from_str(
        &fake
            .last("/rest/v1/rpc/sections_op_update")
            .expect("the op was called")
            .body,
    )
    .unwrap();
    assert_eq!(
        body,
        json!({"p_workspace_id": "w", "p_section_id": "s1",
               "p_patch": {"starts_on": "2026-10-05", "ends_on": "2026-10-11"}})
    );
}
