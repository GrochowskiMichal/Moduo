//! NT-55 (AC9, AC22, AC14 their parts): ⏎ opens the List's cursor as the full page, Esc and ⌘[
//! close it, ↑ k ↓ j walk the view's order; a task opens by id or handle through one entry
//! (`OpenEntity`) with reveal, "Deleted task" and "Private item"; the welcome shows once per
//! person; the agent mark shows on the row and the session lines in the right pane.
//!
//! The traps: the page's keys are their own scope (bound in the registry); a handle the server
//! can't answer is asked again, never "gone"; the handle lookup goes out as the web app's reads.

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use futures::future::LocalBoxFuture;
use futures::FutureExt as _;
use jiff::tz::TimeZone;
use moduo_app::hotkeys::{self, Scope};
use moduo_app::prefs_domain::SyncedPrefs;
use moduo_app::tasks_frame::{CenterPane, TasksFrame};
use moduo_app::tasks_open::{LinkNotice, LinkServer, OpenEntity};
use moduo_app::tasks_places::DetailHost;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_contracts::model::{AgentSession, Bucket, Task};
use moduo_contracts::vocab::{AgentSessionState, TaskStatus};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_commands::{handle_with_current_key, ClientServer};
use moduo_tasks_core::GroupBy;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, WeakEntity,
    Window,
};
use moduo_ui::Root;

// ── Fixtures ─────────────────────────────────────────────────────────────────

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt55-{name}-{}", std::process::id()));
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

fn task(id: &str, bucket: &str, position: &str, creator: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: bucket.into(),
        title: format!("Task {id}"),
        position: position.into(),
        creator_id: creator.into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        ..Task::default()
    }
}

fn agent(task_id: &str) -> AgentSession {
    let now = jiff::Timestamp::now().to_string();
    AgentSession {
        id: "a1".into(),
        workspace_id: "w1".into(),
        task_id: task_id.into(),
        user_id: "u1".into(),
        agent: "Claude".into(),
        state: AgentSessionState::Working,
        note: Some("Writing the brief".into()),
        step: Some(2),
        steps: Some(5),
        links: vec![],
        earlier: vec![],
        summary_at: None,
        summary_posted_at: None,
        started_at: now.clone(),
        updated_at: now,
        stopped_at: None,
        deleted_at: None,
    }
}

fn snap_with(creator: &str, agents: Vec<AgentSession>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(vec![
            task("t0", "p1", "a", creator),
            task("t1", "p1", "b", creator),
            task("t2", "p1", "c", creator),
            task("i0", "inbox-1", "a", creator),
        ]),
        buckets: Arc::new(vec![bucket("inbox-1", true), bucket("p1", false)]),
        agent_sessions: Arc::new(agents),
        ..Snapshot::default()
    })
}

fn snap() -> Arc<Snapshot> {
    // Someone else made the tasks: a fresh person here sees the welcome.
    snap_with("u2", vec![])
}

type Answer = Result<Option<String>, ()>;

/// A link server that answers from the test.
#[derive(Default)]
struct FakeLinks {
    handles: RefCell<Vec<(String, Answer)>>,
    deleted: Vec<String>,
    asked: Rc<RefCell<Vec<String>>>,
}

impl LinkServer for FakeLinks {
    fn lookup(
        &self,
        _: &str,
        handle: &str,
        _: &App,
    ) -> LocalBoxFuture<'static, Result<Option<String>, ()>> {
        self.asked.borrow_mut().push(handle.to_string());
        let mut all = self.handles.borrow_mut();
        let answer = match all.iter().position(|(h, _)| h == handle) {
            Some(i) if all.len() > 1 && all.iter().filter(|(h, _)| h == handle).count() > 1 => {
                all.remove(i).1
            }
            Some(i) => all[i].1.clone(),
            None => Ok(None),
        };
        async move { answer }.boxed_local()
    }

    fn deleted(
        &self,
        _: &WeakEntity<TasksFrame>,
        id: &str,
        _: &App,
    ) -> LocalBoxFuture<'static, bool> {
        let yes = self.deleted.iter().any(|d| d == id);
        async move { yes }.boxed_local()
    }
}

// ── The centre and the right pane in a window ────────────────────────────────

struct Host {
    frame: Entity<TasksFrame>,
    center: Entity<CenterPane>,
    detail: Entity<DetailHost>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .w(px(1400.))
            .h(px(800.))
            .flex()
            .child(div().w(px(1000.)).h_full().child(self.center.clone()))
            .child(div().w(px(400.)).h_full().child(self.detail.clone()))
    }
}

fn mount_with(
    cx: &mut TestAppContext,
    name: &str,
    prefs: bool,
    snapshot: Arc<Snapshot>,
) -> (AnyWindowHandle, Entity<TasksFrame>) {
    cx.update(moduo_ui::init);
    cx.update(hotkeys::init);
    cx.update(moduo_app::tasks_open::init);
    let dir = folder(name);
    if prefs {
        let d = dir.clone();
        cx.update(|cx| SyncedPrefs::init(cx, &d));
    }
    let slot: Rc<RefCell<Option<Entity<Host>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        let (f1, f2) = (frame.clone(), frame.clone());
        let host = cx.new(|cx| Host {
            frame,
            center: cx.new(|cx| CenterPane::new(f1, cx)),
            detail: cx.new(|cx| DetailHost::new(f2, cx)),
        });
        *s.borrow_mut() = Some(host.clone());
        Root::new(host, window, cx)
    });
    let host = slot.borrow().clone().unwrap();
    let frame = cx.update(|cx| host.read(cx).frame.clone());
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, _| w.activate_window()).unwrap();
    frame.update(cx, |f, cx| {
        f.set_snapshot(snapshot, cx);
        f.pick("p1", cx);
    });
    cx.run_until_parked();
    (h, frame)
}

fn mount(cx: &mut TestAppContext, name: &str) -> (AnyWindowHandle, Entity<TasksFrame>) {
    mount_with(cx, name, false, snap())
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

fn label(cx: &mut TestAppContext, h: AnyWindowHandle, id: &str) -> Option<String> {
    let id = gpui::SharedString::from(id.to_string());
    cx.update_window(h, |_, w, cx| {
        w.render_frame(cx);
        w.try_find(id)
            .and_then(|n| n.label().map(|s| s.to_string()))
    })
    .unwrap()
}

fn cursor(cx: &mut TestAppContext, frame: &Entity<TasksFrame>) -> Option<String> {
    cx.update(|cx| frame.read(cx).cursor().map(str::to_string))
}

/// The List focused, its cursor on `id`.
fn focus_list(cx: &mut TestAppContext, h: AnyWindowHandle, frame: &Entity<TasksFrame>, id: &str) {
    frame.update(cx, |f, cx| f.select(Some(id.into()), cx));
    let list = cx.update(|cx| frame.read(cx).list().clone());
    act(cx, h, move |w, cx| {
        let focus = list.update(cx, |l, cx| l.focus_handle(cx));
        focus.focus(w, cx);
    });
}

fn links(frame: &Entity<TasksFrame>, cx: &mut TestAppContext, server: FakeLinks) {
    let server: Rc<dyn LinkServer> = Rc::new(server);
    frame.update(cx, |f, _| f.opener_mut().set_server(server));
}

fn open(cx: &mut TestAppContext, h: AnyWindowHandle, e: OpenEntity) {
    act(cx, h, move |w, cx| w.dispatch_action(Box::new(e), cx));
}

// ── The registry ─────────────────────────────────────────────────────────────

#[test]
fn tasks_open_and_the_task_page_keys_are_bound() {
    let open = hotkeys::find("tasks.open").expect("tasks.open");
    assert_eq!((open.scope, open.keys), (Scope::Tasks, &["enter"][..]));
    let close = hotkeys::find("task-page.close").expect("task-page.close");
    assert_eq!(
        (close.scope, close.keys),
        (Scope::TaskPage, &["escape", "cmd-["][..])
    );
    let prev = hotkeys::find("task-page.prev").expect("task-page.prev");
    assert_eq!(prev.keys, &["up", "k"]);
    let next = hotkeys::find("task-page.next").expect("task-page.next");
    assert_eq!(next.keys, &["down", "j"]);
    assert_eq!(Scope::TaskPage.context(), "TaskPage");
    assert!(
        !close.in_inputs,
        "typing in the details never closes the page"
    );
}

// ── The full page ────────────────────────────────────────────────────────────

#[gpui::test]
fn enter_opens_the_full_page_esc_and_cmd_bracket_close(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "enter");
    focus_list(cx, h, &frame, "t1");
    assert!(!shown(cx, h, "task-full-page"));
    press(cx, h, "enter");
    assert!(shown(cx, h, "task-full-page"), "⏎ opens the cursor's task");
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("2 of 3")
    );
    assert!(shown(cx, h, "task-page-back"));
    press(cx, h, "escape");
    assert!(!shown(cx, h, "task-full-page"), "Esc closes it");
    assert_eq!(
        cursor(cx, &frame).as_deref(),
        Some("t1"),
        "the cursor stays"
    );

    press(cx, h, "enter");
    assert!(shown(cx, h, "task-full-page"), "the List had focus back");
    press(cx, h, "cmd-[");
    assert!(!shown(cx, h, "task-full-page"), "⌘[ closes it");
}

#[gpui::test]
fn up_and_down_walk_the_views_order(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "walk");
    focus_list(cx, h, &frame, "t0");
    press(cx, h, "enter");
    press(cx, h, "down");
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t1"));
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("2 of 3")
    );
    press(cx, h, "j");
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t2"));
    press(cx, h, "j");
    assert_eq!(
        cursor(cx, &frame).as_deref(),
        Some("t2"),
        "the end stays put"
    );
    press(cx, h, "k");
    press(cx, h, "up");
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t0"));
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("1 of 3")
    );
}

// ── Open by id or handle ─────────────────────────────────────────────────────

#[gpui::test]
fn mod_142_reveals_the_row_in_its_project_and_unfolds_its_group(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "reveal");
    let server = FakeLinks::default();
    server
        .handles
        .borrow_mut()
        .push(("MOD-142".into(), Ok(Some("t2".into()))));
    links(&frame, cx, server);

    // From the Inbox: the place snaps to the task's project.
    frame.update(cx, |f, cx| f.pick("inbox", cx));
    act(cx, h, |_, _| {});
    open(cx, h, OpenEntity::handle("MOD-142"));
    let place = cx.update(|cx| frame.read(cx).place());
    assert_eq!(place, "p1", "the place snaps to the project");
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t2"));

    // Every group folded: the link's own group opens again.
    let list = cx.update(|cx| frame.read(cx).list().clone());
    list.update(cx, |l, cx| l.set_group_by(GroupBy::Status, cx));
    let keys = cx.update(|cx| list.read(cx).group_keys());
    list.update(cx, |l, cx| {
        l.set_folds(keys.iter().map(|k| (k.clone(), true)).collect(), cx)
    });
    // (The cursor holds its own group open: none while everything is folded.)
    frame.update(cx, |f, cx| f.select(None, cx));
    act(cx, h, |_, _| {});
    assert!(!cx
        .update(|cx| list.read(cx).order())
        .contains(&"t2".to_string()));
    open(cx, h, OpenEntity::handle("MOD-142"));
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t2"));
    assert!(
        cx.update(|cx| list.read(cx).order())
            .contains(&"t2".to_string()),
        "the group unfolded and the row shows"
    );
    assert!(cx.update(|cx| frame.read(cx).opener().notice().is_none()));
}

#[gpui::test]
fn a_deleted_id_says_gone_and_an_unknown_one_private(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "gone");
    links(
        &frame,
        cx,
        FakeLinks {
            deleted: vec!["dead".into()],
            ..FakeLinks::default()
        },
    );
    focus_list(cx, h, &frame, "t1");
    open(cx, h, OpenEntity::task("dead"));
    assert_eq!(label(cx, h, "link-notice").as_deref(), Some("Deleted task"));
    assert_eq!(
        cursor(cx, &frame).as_deref(),
        Some("t1"),
        "never another task"
    );

    open(cx, h, OpenEntity::task("someone-elses"));
    assert_eq!(label(cx, h, "link-notice").as_deref(), Some("Private item"));
    act(cx, h, |w, cx| w.click("link-notice-back", cx));
    assert!(!shown(cx, h, "link-notice"));

    // An id from the same workspace opens as usual.
    open(cx, h, OpenEntity::task("i0"));
    assert_eq!(cursor(cx, &frame).as_deref(), Some("i0"));
    let place = cx.update(|cx| frame.read(cx).place());
    assert_eq!(place, "inbox");
}

#[gpui::test]
fn a_failed_handle_lookup_is_asked_again_never_gone(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "retry");
    let server = FakeLinks::default();
    {
        let mut all = server.handles.borrow_mut();
        all.push(("MOD-7".into(), Err(())));
        all.push(("MOD-7".into(), Ok(Some("t1".into()))));
    }
    let asked = server.asked.clone();
    links(&frame, cx, server);
    open(cx, h, OpenEntity::handle("MOD-7"));
    assert!(!shown(cx, h, "link-notice"), "offline is not gone");
    assert!(
        !cx.update(|cx| frame.read(cx).opener().settled()),
        "the link holds"
    );
    cx.executor()
        .advance_clock(std::time::Duration::from_millis(30_001));
    act(cx, h, |_, _| {});
    assert_eq!(asked.borrow().len(), 2, "asked again after 30 s");
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t1"));
}

#[test]
fn a_handle_typed_with_an_old_key_means_the_current_one() {
    let aliases = vec!["OLD".to_string()];
    assert_eq!(
        handle_with_current_key("OLD-142", Some("MOD"), &aliases),
        "MOD-142"
    );
    assert_eq!(
        handle_with_current_key("XYZ-1", Some("MOD"), &aliases),
        "XYZ-1"
    );
    assert_eq!(handle_with_current_key("MOD-9", None, &aliases), "MOD-9");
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
async fn the_handle_lookup_reads_as_the_web_apps() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/workspaces",
        200,
        r#"[{"task_key": "MOD", "task_key_aliases": ["OLD"]}]"#,
    );
    fake.answer("/rest/v1/entities", 200, r#"[{"entity_id": "t9"}]"#);
    let s = server(&fake).await;
    assert_eq!(
        s.resolve_handle("w1", " old-142 ")
            .await
            .unwrap()
            .as_deref(),
        Some("t9")
    );
    let q = fake.last("/rest/v1/entities").expect("entities read").query;
    for part in [
        "workspace_id=eq.w1",
        "entity_type=eq.task",
        "handle=eq.MOD-142",
        "limit=1",
    ] {
        assert!(q.contains(part), "{part} in {q}");
    }
    // Not a handle: nothing asked.
    let before = fake.all().len();
    assert_eq!(s.resolve_handle("w1", "hello").await.unwrap(), None);
    assert_eq!(fake.all().len(), before);
    // Nothing named: None, not an error.
    fake.answer("/rest/v1/entities", 200, "[]");
    assert_eq!(s.resolve_handle("w1", "MOD-1").await.unwrap(), None);
    // The server failing is an error (asked again), never "gone".
    fake.answer("/rest/v1/entities", 500, r#"{"message": "down"}"#);
    assert!(s.resolve_handle("w1", "MOD-1").await.is_err());
}

// ── The welcome ──────────────────────────────────────────────────────────────

fn welcome_seen(cx: &mut TestAppContext) -> bool {
    cx.update(|cx| {
        SyncedPrefs::value(cx)["tasksOnboarding"]["welcomeSeenAt"]
            .as_str()
            .is_some()
    })
}

#[gpui::test]
fn welcome_shows_once_per_person(cx: &mut TestAppContext) {
    let (h, frame) = mount_with(cx, "welcome", true, snap());
    assert!(shown(cx, h, "tasks-welcome"), "a new person sees it");
    assert!(welcome_seen(cx), "seen the moment it shows");

    // The role answer is saved as the web app's.
    act(cx, h, |w, cx| w.click("welcome-role-developer", cx));
    let role = cx.update(|cx| SyncedPrefs::value(cx)["tasksOnboarding"]["role"].clone());
    assert_eq!(role, serde_json::json!("developer"));
    let dialog = cx
        .update(|cx| frame.read(cx).opener().welcome().dialog().cloned())
        .expect("open");
    act(cx, h, move |w, cx| {
        dialog.update(cx, |d, cx| d.dismiss(w, cx))
    });
    assert!(!shown(cx, h, "tasks-welcome"), "closed");

    // Another snapshot, then another frame on the same preferences: never again by itself.
    frame.update(cx, |f, cx| f.set_snapshot(snap(), cx));
    act(cx, h, |_, _| {});
    assert!(!shown(cx, h, "tasks-welcome"));
    let frame2 = cx.update(|cx| cx.new(|cx| TasksFrame::new_in("u1", "w1", None, cx)));
    frame2.update(cx, |f, cx| f.set_snapshot(snap(), cx));
    cx.run_until_parked();
    assert!(cx.update(|cx| frame2.read(cx).opener().welcome().dialog().is_none()));
}

#[gpui::test]
fn someone_who_made_tasks_here_never_sees_it(cx: &mut TestAppContext) {
    let (h, _) = mount_with(cx, "welcome-experienced", true, snap_with("u1", vec![]));
    assert!(!shown(cx, h, "tasks-welcome"));
    assert!(welcome_seen(cx), "skipped, and marked seen");
}

// ── The agent ────────────────────────────────────────────────────────────────

#[gpui::test]
fn the_agent_mark_shows_on_the_row_and_the_session_in_the_pane(cx: &mut TestAppContext) {
    let (h, frame) = mount_with(cx, "agent", false, snap_with("u2", vec![agent("t1")]));
    assert_eq!(
        label(cx, h, "row-agent-t1").as_deref(),
        Some("Claude · working"),
        "the row's quiet mark"
    );
    assert!(!shown(cx, h, "row-agent-t0"));
    frame.update(cx, |f, cx| f.select(Some("t1".into()), cx));
    act(cx, h, |_, _| {});
    assert!(shown(cx, h, "detail-agent-session"), "the session lines");
    frame.update(cx, |f, cx| f.select(Some("t0".into()), cx));
    act(cx, h, |_, _| {});
    assert!(!shown(cx, h, "detail-agent-session"));
}

#[allow(dead_code)]
fn _notice_is_public(n: LinkNotice) -> &'static str {
    n.words()
}
