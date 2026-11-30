//! NT-55 review fixes: the full page closes on another place or workspace and when its task goes,
//! and walks the view as it is now; the welcome waits for the sign-in's reconcile; a loaded task
//! opens by its handle (typed "mod 142" or with an earlier key) without the server; the link's hold
//! follows the link; a link into a folded group unfolds in place; a deleted task's handle says so.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use futures::future::LocalBoxFuture;
use futures::FutureExt as _;
use jiff::tz::TimeZone;
use moduo_app::hotkeys;
use moduo_app::prefs_domain::SyncedPrefs;
use moduo_app::tasks_frame::{CenterPane, TasksFrame};
use moduo_app::tasks_open::{LinkServer, OpenEntity};
use moduo_app::tasks_places::DetailHost;
use moduo_app::workspaces::{TaskKey, WorkspaceStore};
use moduo_auth::{Auth, FixedClock, MemoryStore, Session as AuthSession, SessionStore, User};
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_commands::ClientServer;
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
    let dir = std::env::temp_dir().join(format!("moduo-nt55r-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bucket(id: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u1".into(),
        name: if system { "Inbox" } else { "Website" }.into(),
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

fn task(id: &str, bucket: &str, position: &str, number: i64) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: bucket.into(),
        title: format!("Task {id}"),
        position: position.into(),
        creator_id: "u2".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        number: Some(number),
        ..Task::default()
    }
}

fn base() -> Vec<Task> {
    vec![
        task("t0", "p1", "a", 140),
        task("t1", "p1", "b", 141),
        task("t2", "p1", "c", 142),
        task("i0", "inbox-1", "a", 1),
    ]
}

fn snap_of(tasks: Vec<Task>) -> Arc<Snapshot> {
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        rest_loaded: true,
        tasks: Arc::new(tasks),
        buckets: Arc::new(vec![bucket("inbox-1", true), bucket("p1", false)]),
        ..Snapshot::default()
    })
}

type Answer = Result<Option<String>, ()>;

/// A link server that answers from the test and says what it was asked.
#[derive(Default)]
struct FakeLinks {
    handles: HashMap<String, Answer>,
    deleted: Vec<String>,
    asked: Rc<RefCell<Vec<String>>>,
}

impl LinkServer for FakeLinks {
    fn lookup(&self, _: &str, handle: &str, _: &App) -> LocalBoxFuture<'static, Answer> {
        self.asked.borrow_mut().push(handle.to_string());
        let answer = self.handles.get(handle).cloned().unwrap_or(Ok(None));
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

struct Host {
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

/// The centre and the right pane over one frame; `before` runs once the preferences exist (when
/// asked for) and before the first snapshot.
fn mount_with(
    cx: &mut TestAppContext,
    name: &str,
    prefs: bool,
    snapshot: Arc<Snapshot>,
    before: impl FnOnce(&mut TestAppContext),
) -> (AnyWindowHandle, Entity<TasksFrame>) {
    cx.update(moduo_ui::init);
    cx.update(hotkeys::init);
    cx.update(moduo_app::tasks_open::init);
    let dir = folder(name);
    if prefs {
        let d = dir.clone();
        cx.update(|cx| SyncedPrefs::init(cx, &d));
    }
    before(cx);
    let slot: Rc<RefCell<Option<Entity<TasksFrame>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        *s.borrow_mut() = Some(frame.clone());
        let (f1, f2) = (frame.clone(), frame);
        let host = cx.new(|cx| Host {
            center: cx.new(|cx| CenterPane::new(f1, cx)),
            detail: cx.new(|cx| DetailHost::new(f2, cx)),
        });
        Root::new(host, window, cx)
    });
    let frame = slot.borrow().clone().unwrap();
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
    mount_with(cx, name, false, snap_of(base()), |_| {})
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

fn place(cx: &mut TestAppContext, frame: &Entity<TasksFrame>) -> String {
    cx.update(|cx| frame.read(cx).place())
}

/// The List focused on `id`, then ⏎: the page is open.
fn open_page_on(cx: &mut TestAppContext, h: AnyWindowHandle, frame: &Entity<TasksFrame>, id: &str) {
    frame.update(cx, |f, cx| f.select(Some(id.into()), cx));
    let list = cx.update(|cx| frame.read(cx).list().clone());
    act(cx, h, move |w, cx| {
        let focus = list.update(cx, |l, cx| l.focus_handle(cx));
        focus.focus(w, cx);
    });
    press(cx, h, "enter");
    assert!(shown(cx, h, "task-full-page"), "⏎ opened the page");
}

fn links(frame: &Entity<TasksFrame>, cx: &mut TestAppContext, server: FakeLinks) {
    let server: Rc<dyn LinkServer> = Rc::new(server);
    frame.update(cx, |f, _| f.opener_mut().set_server(server));
}

fn open(cx: &mut TestAppContext, h: AnyWindowHandle, e: OpenEntity) {
    act(cx, h, move |w, cx| w.dispatch_action(Box::new(e), cx));
}

fn snapshot(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    frame: &Entity<TasksFrame>,
    s: Arc<Snapshot>,
) {
    frame.update(cx, |f, cx| f.set_snapshot(s, cx));
    act(cx, h, |_, _| {});
}

// ── 1. Another place or workspace closes the page ────────────────────────────

#[gpui::test]
fn another_place_closes_the_page_and_the_list_has_focus_back(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "place");
    open_page_on(cx, h, &frame, "t1");
    frame.update(cx, |f, cx| f.pick("inbox", cx));
    act(cx, h, |_, _| {});
    assert!(!shown(cx, h, "task-full-page"), "the Inbox shows its List");
    // The same place again keeps the page.
    open_page_on(cx, h, &frame, "i0");
    frame.update(cx, |f, cx| f.pick("inbox", cx));
    act(cx, h, |_, _| {});
    assert!(shown(cx, h, "task-full-page"), "the same place keeps it");
    frame.update(cx, |f, cx| f.pick("p1", cx));
    act(cx, h, |_, _| {});
    assert!(!shown(cx, h, "task-full-page"));
    // The List took focus back: ⏎ opens the cursor's task again.
    press(cx, h, "enter");
    assert!(shown(cx, h, "task-full-page"), "the List had focus back");
}

#[gpui::test]
fn another_workspace_closes_the_page(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "workspace");
    open_page_on(cx, h, &frame, "t1");
    frame.update(cx, |f, cx| f.open_workspace("w2", cx));
    act(cx, h, |_, _| {});
    assert!(!shown(cx, h, "task-full-page"));
    assert!(cx.update(|cx| frame.read(cx).opener().page().is_none()));
}

// ── 2. The page follows the view ─────────────────────────────────────────────

#[gpui::test]
fn the_page_walks_the_view_as_it_is_now(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "follow");
    open_page_on(cx, h, &frame, "t1");
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("2 of 3")
    );

    // A task arrives above it: the header counts it.
    let mut more = base();
    more.push(task("tn", "p1", "0", 150));
    snapshot(cx, h, &frame, snap_of(more.clone()));
    assert_eq!(
        label(cx, h, "task-page-position").as_deref(),
        Some("3 of 4")
    );
    press(cx, h, "k");
    assert_eq!(
        cursor(cx, &frame).as_deref(),
        Some("t0"),
        "↑ walks the new order"
    );
    press(cx, h, "j");
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t1"));

    // Moved out of the view: the page keeps its task (no backstop under it), with no position.
    let moved: Vec<Task> = more
        .iter()
        .cloned()
        .map(|mut t| {
            if t.id == "t1" {
                t.bucket_id = "inbox-1".into();
            }
            t
        })
        .collect();
    snapshot(cx, h, &frame, snap_of(moved));
    assert!(shown(cx, h, "task-full-page"));
    assert_eq!(
        cursor(cx, &frame).as_deref(),
        Some("t1"),
        "the body stays on its task"
    );
    assert_eq!(label(cx, h, "task-page-position"), None);

    // Gone from the workspace: the page closes, the List has focus.
    let gone: Vec<Task> = more.into_iter().filter(|t| t.id != "t1").collect();
    snapshot(cx, h, &frame, snap_of(gone));
    assert!(!shown(cx, h, "task-full-page"), "its task was deleted");
    assert_ne!(cursor(cx, &frame).as_deref(), Some("t1"));
    press(cx, h, "enter");
    assert!(shown(cx, h, "task-full-page"), "the List had focus back");
}

// ── 3. The welcome waits for the reconcile ───────────────────────────────────

fn welcome_seen(cx: &mut TestAppContext) -> Option<String> {
    cx.update(|cx| {
        SyncedPrefs::value(cx)["tasksOnboarding"]["welcomeSeenAt"]
            .as_str()
            .map(str::to_string)
    })
}

/// A signed-in client of `url` (the session is in hand; nothing refreshes).
fn client(cx: &mut TestAppContext, url: &str) -> Client {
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
        url,
        "k",
        keychain,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    let a = auth.clone();
    let restored =
        cx.update(|cx| moduo_app::runtime::spawn_io(cx, async move { a.restore().await }));
    cx.foreground_executor().block_test(restored).unwrap();
    Client::new(url, "k", auth)
}

fn io(cx: &mut TestAppContext) {
    cx.executor().allow_parking();
    cx.update(moduo_app::runtime::init);
}

fn fake(cx: &mut TestAppContext) -> Fake {
    let fake = cx.update(|cx| moduo_app::runtime::spawn_io(cx, Fake::start()));
    cx.foreground_executor().block_test(fake)
}

fn until(cx: &mut TestAppContext, what: &str, f: impl Fn(&mut TestAppContext) -> bool) {
    for _ in 0..400 {
        cx.run_until_parked();
        if f(cx) {
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    panic!("timed out waiting for {what}");
}

#[gpui::test]
fn the_welcome_waits_for_the_sign_in_reconcile(cx: &mut TestAppContext) {
    io(cx);
    // A server that takes the request and never answers: the reconcile is still running.
    let silent = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", silent.local_addr().unwrap());
    let c = client(cx, &url);
    let (h, _frame) = mount_with(cx, "welcome-wait", true, snap_of(base()), move |cx| {
        cx.update(|cx| SyncedPrefs::signed_in(cx, "u1", c));
    });
    assert!(!cx.update(|cx| SyncedPrefs::ready(cx)));
    assert!(
        !shown(cx, h, "tasks-welcome"),
        "a new device's copy says nothing yet"
    );
    assert_eq!(
        welcome_seen(cx),
        None,
        "and nothing is stamped over the account's copy"
    );
    drop(silent);
}

#[gpui::test]
fn a_failed_reconcile_lets_the_welcome_decide(cx: &mut TestAppContext) {
    io(cx);
    let fake = fake(cx);
    fake.answer("/rest/v1/user_preferences", 500, r#"{"message": "down"}"#);
    let c = client(cx, &fake.url);
    let (h, _frame) = mount_with(cx, "welcome-failed", true, snap_of(base()), move |cx| {
        cx.update(|cx| SyncedPrefs::signed_in(cx, "u1", c));
    });
    until(cx, "the reconcile to fail", |cx| {
        cx.update(|cx| SyncedPrefs::ready(cx))
    });
    assert!(shown(cx, h, "tasks-welcome"), "checked again once ready");
}

#[gpui::test]
fn an_account_that_saw_it_never_sees_it_on_a_new_device(cx: &mut TestAppContext) {
    io(cx);
    let fake = fake(cx);
    fake.answer(
        "/rest/v1/user_preferences",
        200,
        r#"[{"preferences": {"tasksOnboarding": {"welcomeSeenAt": "2026-01-01T00:00:00Z"}},
             "preferences_updated_at": "2026-01-01T00:00:00Z"}]"#,
    );
    let c = client(cx, &fake.url);
    let (h, _frame) = mount_with(cx, "welcome-seen", true, snap_of(base()), move |cx| {
        cx.update(|cx| SyncedPrefs::signed_in(cx, "u1", c));
    });
    until(cx, "the reconcile", |cx| {
        cx.update(|cx| SyncedPrefs::ready(cx))
    });
    assert!(!shown(cx, h, "tasks-welcome"));
    assert_eq!(
        welcome_seen(cx).as_deref(),
        Some("2026-01-01T00:00:00Z"),
        "the account's copy stands"
    );
    assert_eq!(
        fake.count("/rest/v1/rpc/prefs_op_set"),
        0,
        "nothing pushed over it"
    );
}

// ── 4 and 5. A handle from loaded data ───────────────────────────────────────

fn mod_key() -> TaskKey {
    TaskKey {
        key: Some("MOD".into()),
        aliases: vec!["OLD".into()],
    }
}

#[gpui::test]
fn a_loaded_task_opens_by_its_handle_without_the_server(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "handle-local");
    frame.update(cx, |f, _| f.opener_mut().set_task_key("w1", mod_key()));
    // No connection and no server: what's loaded answers.
    open(cx, h, OpenEntity::handle("MOD-142"));
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t2"));
    assert!(!shown(cx, h, "link-notice"), "never \"Private item\"");

    let server = FakeLinks::default();
    let asked = server.asked.clone();
    links(&frame, cx, server);
    frame.update(cx, |f, cx| f.pick("inbox", cx));
    act(cx, h, |_, _| {});
    open(cx, h, OpenEntity::handle("mod 141"));
    assert_eq!(
        cursor(cx, &frame).as_deref(),
        Some("t1"),
        "typed with a space"
    );
    assert_eq!(place(cx, &frame), "p1");
    open(cx, h, OpenEntity::handle("OLD-140"));
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t0"), "an earlier key");
    assert!(
        asked.borrow().is_empty(),
        "the server was never asked: {:?}",
        asked.borrow()
    );
}

#[gpui::test]
fn another_workspaces_key_is_not_this_ones(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "handle-other-ws");
    frame.update(cx, |f, _| f.opener_mut().set_task_key("w9", mod_key()));
    let server = FakeLinks::default();
    let asked = server.asked.clone();
    links(&frame, cx, server);
    open(cx, h, OpenEntity::handle("MOD-142"));
    assert_eq!(
        asked.borrow().as_slice(),
        ["MOD-142"],
        "asked, as with no key"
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
async fn a_handle_typed_with_a_space_is_looked_up_as_key_dash_number() {
    let fake = Fake::start().await;
    fake.answer("/rest/v1/workspaces", 200, r#"[{"task_key": "MOD"}]"#);
    fake.answer("/rest/v1/entities", 200, r#"[{"entity_id": "t9"}]"#);
    let s = server(&fake).await;
    assert_eq!(
        s.resolve_handle("w1", "mod 142").await.unwrap().as_deref(),
        Some("t9")
    );
    let q = fake.last("/rest/v1/entities").expect("entities read").query;
    assert!(q.contains("handle=eq.MOD-142"), "{q}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_workspaces_read_keeps_each_task_key_on_the_device() {
    let fake = Fake::start().await;
    fake.answer(
        "/rest/v1/workspaces",
        200,
        r#"[{"id":"w1","name":"Alpha","owner_id":"u1","task_key":"MOD","task_key_aliases":["OLD"],"workspace_members":[]},
            {"id":"w2","name":"Beta","owner_id":"u1","workspace_members":[]}]"#,
    );
    let s = server(&fake).await;
    let store = WorkspaceStore::new(folder("keys"));
    moduo_app::workspaces::load(&s.client, "u1", &store)
        .await
        .unwrap();
    assert_eq!(store.task_key("u1", "w1"), mod_key());
    assert_eq!(store.task_key("u1", "w2"), TaskKey::default());
    assert_eq!(
        store.task_key("u2", "w1"),
        TaskKey::default(),
        "only your own"
    );
}

// ── 6. The hold follows the link ─────────────────────────────────────────────

#[gpui::test]
fn the_hold_follows_the_link_not_only_snapshots(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "hold");
    let hold = |cx: &mut TestAppContext| cx.update(|cx| frame.read(cx).inputs().hold_default);
    assert!(!hold(cx));
    let mut server = FakeLinks::default();
    server.handles.insert("MOD-7".into(), Err(()));
    links(&frame, cx, server);
    frame.update(cx, |f, cx| f.select(Some("t0".into()), cx));
    open(cx, h, OpenEntity::handle("MOD-7"));
    assert!(!cx.update(|cx| frame.read(cx).opener().settled()));
    assert!(
        hold(cx),
        "while the link waits, nothing else moves the place"
    );
    // Picking another task lets the failed link go.
    frame.update(cx, |f, cx| f.select(Some("t2".into()), cx));
    assert!(cx.update(|cx| frame.read(cx).opener().settled()));
    assert!(!hold(cx));
}

// ── 7. A folded group unfolds in place ───────────────────────────────────────

#[gpui::test]
fn a_link_into_a_folded_group_unfolds_in_place(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "fold");
    frame.update(cx, |f, cx| f.pick("all", cx));
    act(cx, h, |_, _| {});
    assert_eq!(place(cx, &frame), "all");
    let list = cx.update(|cx| frame.read(cx).list().clone());
    list.update(cx, |l, cx| l.set_group_by(GroupBy::Status, cx));
    let keys = cx.update(|cx| list.read(cx).group_keys());
    list.update(cx, |l, cx| {
        l.set_folds(keys.iter().map(|k| (k.clone(), true)).collect(), cx)
    });
    frame.update(cx, |f, cx| f.select(None, cx));
    act(cx, h, |_, _| {});
    assert!(!cx
        .update(|cx| list.read(cx).order())
        .contains(&"t2".to_string()));
    open(cx, h, OpenEntity::task("t2"));
    assert_eq!(
        place(cx, &frame),
        "all",
        "the view open holds the task: no jump"
    );
    assert_eq!(cursor(cx, &frame).as_deref(), Some("t2"));
    assert!(cx
        .update(|cx| list.read(cx).order())
        .contains(&"t2".to_string()));
}

// ── 8. A deleted task's handle ───────────────────────────────────────────────

#[gpui::test]
fn a_deleted_tasks_handle_says_deleted_task(cx: &mut TestAppContext) {
    let (h, frame) = mount(cx, "deleted-handle");
    // The registry keeps a deleted task's handle (tombstoned), so the lookup names its id.
    let mut server = FakeLinks {
        deleted: vec!["dead".into()],
        ..FakeLinks::default()
    };
    server
        .handles
        .insert("MOD-9".into(), Ok(Some("dead".into())));
    links(&frame, cx, server);
    open(cx, h, OpenEntity::handle("MOD-9"));
    assert_eq!(label(cx, h, "link-notice").as_deref(), Some("Deleted task"));
}
